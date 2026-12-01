import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'
import { cleanPath, createTracker, SOUNDS } from './worker'

const ev = (state: 'working' | 'blocked' | 'waiting' | 'done', outcome?: string, paneKey = 'p1') =>
  ({ paneKey, state, mainAgent: outcome ? { outcome } : undefined })

test('maps a full turn to prompt, ask, prompt-free resume, then done', () => {
  const s = createTracker()
  assert.equal(s(ev('working')), 'prompt')
  assert.equal(s(ev('working')), null) // repeat
  assert.equal(s(ev('blocked')), 'ask')
  assert.equal(s(ev('working')), null) // permission approved
  assert.equal(s(ev('done')), null) // outcome not known yet
  assert.equal(s(ev('done', 'success')), 'done')
  assert.equal(s(ev('done', 'success')), null) // repeat
  assert.equal(s(ev('working')), 'prompt') // next prompt
  assert.equal(s(ev('done', 'failure')), 'failure')
})

test('after a restart, an agent already mid-task does not play the prompt sound', () => {
  const midTask = { paneKey: 'p1', state: 'working' as const, receivedAt: 200_000, mainAgent: { stateStartedAt: 50_000 } }
  assert.equal(createTracker()(midTask), null)
  const oldDone = { ...midTask, state: 'done' as const, mainAgent: { outcome: 'success', stateStartedAt: 50_000 } }
  assert.equal(createTracker()(oldDone), null) // replayed on restart, finished long ago
  const fresh = { ...midTask, mainAgent: { stateStartedAt: 199_500 } }
  assert.equal(createTracker()(fresh), 'prompt')
})

test('a pasted path loses its surrounding quotes and spaces', () => {
  assert.equal(cleanPath(' "C:\\My Sounds\\done.mp3" '), 'C:\\My Sounds\\done.mp3')
  assert.equal(cleanPath('C:\\a.wav'), 'C:\\a.wav')
  assert.equal(cleanPath('  '), '')
  assert.equal(cleanPath(undefined), '')
})

test('waiting counts as asking, answering it plays prompt, and panes are tracked apart', () => {
  const s = createTracker()
  assert.equal(s(ev('waiting')), 'ask')
  assert.equal(s(ev('working')), 'prompt')
  assert.equal(s(ev('working', undefined, 'p2')), 'prompt')
})

test('cancelled and interrupted agents play the stopped sound; other outcomes are silent', () => {
  assert.equal(createTracker()(ev('done', 'cancellation')), 'stopped')
  assert.equal(createTracker()(ev('done', 'interruption')), 'stopped')
  assert.equal(createTracker()(ev('done', 'superseded')), null)
})

test('the panel lists every sound with its cleaned path, and clearing one silences it', async () => {
  const host = mockHost({ settings: { done: '"C:\\Sounds\\job done.mp3"' } })
  const worker = await mountWorker(main, { host })
  const { sounds } = await worker.request('sounds.list')
  // Every sound must be a setting declared in orca-plugin.json, or its path could never be saved.
  assert.deepEqual(sounds.map((s) => s.key), SOUNDS.map((s) => s.key))
  assert.equal(sounds.find((s) => s.key === 'done')?.path, 'C:\\Sounds\\job done.mp3')
  assert.equal(sounds.find((s) => s.key === 'launch')?.path, '')

  await worker.request('sounds.clear', { key: 'done' })
  assert.equal(host.data().settings.done, '')
  assert.equal(worker.posts.at(-1)?.event, 'sounds.changed')
  await assert.rejects(worker.request('sounds.clear', { key: 'nope' }))
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})
