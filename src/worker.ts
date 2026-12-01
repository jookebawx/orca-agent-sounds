// Plays a sound for agent and workspace events, and answers the panel that picks the sound files.
// Orca transpiles this file when it loads: no build step.
import { execFile, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { OrcaWorkerApi } from 'orca/worker'
import type { SoundRow } from './protocol'

/** Every sound the plugin plays. Each `key` is also a setting in orca-plugin.json holding the file path. */
export const SOUNDS = [
  { key: 'prompt', title: 'Prompt sent' },
  { key: 'ask', title: 'Agent needs you' },
  { key: 'done', title: 'Task finished' },
  { key: 'failure', title: 'Agent failed' },
  { key: 'stopped', title: 'Agent cancelled or interrupted' },
  { key: 'launch', title: 'Agent launched' },
  { key: 'workspaceCreated', title: 'Workspace created' },
  { key: 'workspaceRemoved', title: 'Workspace removed' },
] as const
export type Sound = (typeof SOUNDS)[number]['key']

const isSound = (key: unknown): key is Sound => SOUNDS.some((s) => s.key === key)

type Status = {
  paneKey: string
  state: 'working' | 'blocked' | 'waiting' | 'done'
  receivedAt?: number
  mainAgent?: { outcome?: string; stateStartedAt?: number }
}

const OUTCOME_SOUNDS: Record<string, Sound> = {
  success: 'done',
  failure: 'failure',
  cancellation: 'stopped',
  interruption: 'stopped',
}

/** Returns a function that maps each status event to the sound it should play, or null. */
export function createTracker(): (e: Status) => Sound | null {
  // Orca can repeat an event or fill in the outcome later, so only a changed state+outcome plays.
  const last = new Map<string, { state: Status['state']; sig: string }>()
  return (e) => {
    const sig = `${e.state}:${e.mainAgent?.outcome ?? ''}`
    const prev = last.get(e.paneKey)
    last.set(e.paneKey, { state: e.state, sig })
    if (prev?.sig === sig) return null
    // After a worker or Orca restart there is no prev and Orca replays old states. One already
    // seconds old is not news (a fresh prompt arrives ~20ms after its state starts).
    if (!prev && (e.receivedAt ?? 0) - (e.mainAgent?.stateStartedAt ?? Infinity) > 5000) return null
    switch (e.state) {
      // blocked→working is a permission approval, not a new prompt
      case 'working': return prev?.state === 'working' || prev?.state === 'blocked' ? null : 'prompt'
      case 'blocked':
      case 'waiting': return 'ask'
      case 'done': return OUTCOME_SOUNDS[e.mainAgent?.outcome ?? ''] ?? null
    }
  }
}

/** A pasted path often arrives wrapped in quotes (Explorer's "Copy as path"). */
export const cleanPath = (value: unknown): string =>
  typeof value === 'string' ? value.trim().replace(/^["']+|["']+$/g, '').trim() : ''

const WINDOWS_ONLY = 'Agent Sounds plays sounds on Windows only for now.'

/** Runs a script without any argument quoting: -EncodedCommand takes base64 UTF-16. */
const powershellArgs = (script: string) =>
  ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')]

// Windows' MediaPlayer plays mp3, wav, m4a and more. Each stdin line is one base64 UTF-8 path
// (base64 keeps non-ASCII paths intact); each answer line is `ok` or `error <why>`.
// The last few players stay open so overlapping sounds finish.
const PLAYER_SCRIPT = `
Add-Type -AssemblyName PresentationCore
$players = New-Object System.Collections.Queue
while ($null -ne ($line = [Console]::In.ReadLine())) {
  try {
    $file = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line))
    if (-not (Test-Path -LiteralPath $file)) { throw 'file not found' }
    $p = New-Object System.Windows.Media.MediaPlayer; $p.Open([uri]$file); $p.Play(); $players.Enqueue($p)
    while ($players.Count -gt 4) { $players.Dequeue().Close() }
    [Console]::Out.WriteLine('ok')
  } catch { [Console]::Out.WriteLine('error ' + $_.Exception.Message) }
}`

// The standard Windows file picker. An invisible always-on-top owner keeps it from opening behind Orca.
const PICK_SCRIPT = `
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form; $owner.TopMost = $true
$d = New-Object System.Windows.Forms.OpenFileDialog
$d.Title = 'Choose a sound'
$d.Filter = 'Sound files|*.mp3;*.wav;*.m4a;*.aac;*.wma;*.flac|All files|*.*'
if ($d.ShowDialog($owner) -eq 'OK') { [Console]::Out.Write($d.FileName) }`

const IDLE_MS = 5 * 60_000

/**
 * One long-lived PowerShell process plays every sound: a warm one starts a sound in a few
 * milliseconds, a new process per sound takes about half a second. It starts on the first sound
 * and exits after five quiet minutes, or when its stdin closes because this worker stopped.
 */
function createPlayer(log: (line: string) => void): { play(file: string): void; stop(): void } {
  let child: ReturnType<typeof spawn> | null = null
  let idle: ReturnType<typeof setTimeout> | undefined
  let waiting: string[] = [] // files sent and not yet answered, in order
  const stop = () => {
    clearTimeout(idle)
    child?.stdin?.end()
    child = null
  }
  return {
    stop,
    play(file) {
      if (process.platform !== 'win32') return log(WINDOWS_ONLY)
      if (!child) {
        const started = spawn('powershell', powershellArgs(PLAYER_SCRIPT), { windowsHide: true })
        const sent: string[] = []
        waiting = sent
        createInterface({ input: started.stdout! }).on('line', (line) => {
          const answered = sent.shift()
          if (line !== 'ok') log(`could not play ${answered}: ${line.replace(/^error /, '')}`)
        })
        started.stderr!.resume() // PowerShell's progress noise
        started.stdin!.on('error', () => {}) // a dead player is reported by its exit
        started.on('error', (err) => log(`sound player did not start: ${err.message}`))
        started.on('exit', () => { if (child === started) child = null })
        child = started
      }
      waiting.push(file)
      child.stdin!.write(`${Buffer.from(file, 'utf8').toString('base64')}\n`)
      clearTimeout(idle)
      idle = setTimeout(stop, IDLE_MS)
      idle.unref()
    },
  }
}

/** Opens the file picker and resolves with the chosen path, or '' when the person cancels. */
const pickFile = (): Promise<string> =>
  new Promise((resolve, reject) => {
    execFile('powershell', powershellArgs(PICK_SCRIPT), { windowsHide: true }, (err, stdout) =>
      err ? reject(new Error(err.message.split('\n')[0])) : resolve(stdout.trim())
    )
  })

let stopPlayer = () => {}
/** Orca calls this when it stops or reloads the worker. */
export function deactivate(): void {
  stopPlayer()
}

export default function activate(orca: OrcaWorkerApi): void {
  const fail = (what: string) => (err: unknown) => orca.log(`${what} failed: ${err instanceof Error ? err.message : err}`)
  const player = createPlayer((line) => orca.log(line))
  stopPlayer = player.stop

  /** Plays the file the person chose for this sound; an empty setting is silent. */
  const play = (sound: Sound) =>
    void orca.settings
      .get(sound)
      .then((value) => {
        const file = cleanPath(value)
        if (file) player.play(file)
      })
      .catch(fail(`sound ${sound}`))

  async function rows(): Promise<SoundRow[]> {
    const settings = await orca.settings.get()
    return SOUNDS.map(({ key, title }) => ({ key, title, path: cleanPath(settings[key]) }))
  }

  // What triggers each sound.
  const soundFor = createTracker()
  orca.events.on('agent.status.changed', (e) => {
    const sound = soundFor(e)
    if (!sound) return
    orca.log(`agent ${e.state} ${e.mainAgent?.outcome ?? ''} -> ${sound}`)
    play(sound)
  })
  orca.events.on('workspace.created', () => play('workspaceCreated'))
  orca.events.on('workspace.removed', () => play('workspaceRemoved'))
  // This hook can hold up a launch, so it never waits for the sound.
  orca.hooks.on('agent.launch.before', (_event, next) => {
    play('launch')
    return next()
  })

  // The panel: list the sounds, pick a file, test one, silence one.
  orca.panels.handle('sounds.list', async () => ({ sounds: await rows() }))
  orca.settings.onDidChange(() => void rows().then((sounds) => orca.panels.post('sounds.changed', { sounds })).catch(fail('refresh')))

  let picking = false
  orca.panels.handle('sounds.browse', ({ key }) => {
    if (!isSound(key)) throw new Error(`unknown sound: ${key}`)
    if (process.platform !== 'win32') throw new Error(WINDOWS_ONLY)
    // Answer at once: the person may browse for minutes, longer than a request may stay open.
    // The chosen file reaches the panel through sounds.changed.
    if (!picking) {
      picking = true
      void pickFile()
        .then((file) => (file ? orca.settings.set(key, file) : undefined))
        .catch(fail('file picker'))
        .finally(() => { picking = false })
    }
    return { ok: true as const }
  })
  orca.panels.handle('sounds.clear', async ({ key }) => {
    if (!isSound(key)) throw new Error(`unknown sound: ${key}`)
    await orca.settings.set(key, '')
    return { ok: true as const }
  })
  orca.panels.handle('sounds.test', ({ key }) => {
    if (!isSound(key)) throw new Error(`unknown sound: ${key}`)
    play(key)
    return { ok: true as const }
  })
}
