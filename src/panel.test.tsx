// `orca plugin test .` runs this in Node with the same runtime and checks Orca uses.
import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'

test('shows each sound, asks the worker to browse, and follows changes', async () => {
  const asked: string[] = []
  const sounds = [
    { key: 'done', title: 'Task finished', path: 'C:\\Sounds\\job-done.mp3' },
    { key: 'launch', title: 'Agent launched', path: '' }
  ]
  // Stands in for src/worker.ts: what each plugin.request answers.
  const host = mockHost({
    requests: {
      'sounds.list': () => ({ sounds }),
      'sounds.browse': ({ key }) => (asked.push(`browse ${key}`), { ok: true as const }),
      'sounds.test': ({ key }) => (asked.push(`test ${key}`), { ok: true as const }),
      'sounds.clear': ({ key }) => (asked.push(`clear ${key}`), { ok: true as const })
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'job-done.mp3' }), 'shows the file name, not the whole path')
  assert.ok(view.find({ text: 'Silent' }))

  await view.press({ label: 'Test Task finished' })
  await view.press({ label: 'Silence Task finished' })
  assert.deepEqual(asked, ['test done', 'clear done'])

  // The worker reports the file the person picked.
  await view.post('sounds.changed', { sounds: [sounds[0], { ...sounds[1], path: 'C:\\Sounds\\hello.wav' }] })
  assert.ok(view.find({ text: 'hello.wav' }))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})
