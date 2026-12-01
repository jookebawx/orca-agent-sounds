# Agent Sounds

An [Orca](https://orca.dev) plugin that plays a sound of your choice when something happens to your agents, so you can look away and still know when one needs you.

**Windows only for now.** Needs Orca 1.4.248 or newer.

| Sound | Plays when |
| --- | --- |
| Prompt sent | An agent starts working on a prompt |
| Agent needs you | An agent is waiting on a permission or a question |
| Task finished | An agent finishes successfully |
| Agent failed | An agent finishes with a failure |
| Agent cancelled or interrupted | An agent is cancelled or interrupted |
| Agent launched | Orca starts an agent in a terminal |
| Workspace created | A worktree workspace is created |
| Workspace removed | A worktree workspace is removed |

The first four default to sounds that ship with Windows. The rest start silent.

## Install

```sh
orca plugin install jookebawx/orca-agent-sounds
```

Orca shows what the plugin is allowed to do and asks you to approve it.

## Choose your sounds

Open the **Agent Sounds** panel in Orca's right sidebar (bell icon). Each sound has three buttons:

- **Browse…** opens the Windows file picker.
- **Play** tests the sound.
- **✕** makes that event silent.

mp3, wav, m4a, aac, wma and flac files work. The same values appear under the plugin's settings in Orca's Settings, as one file path per sound.

No sound files come with this plugin. Use files you have the right to use.

## What it does on your machine

- It runs a background worker with your user account's access, which Orca asks you to approve. The worker starts PowerShell to play sounds (`System.Windows.Media.MediaPlayer`) and to show the file picker (`OpenFileDialog`). One PowerShell process stays open while sounds are in use and exits after five quiet minutes.
- It reads agent status and workspace events from Orca. It stores nothing except the eight file paths, in its own Orca settings.
- It makes no network requests and collects no data.

## Known limits

- Permission prompts and questions share one sound.
- Answering an agent's question plays the "Prompt sent" sound.
- A file in a format Windows cannot play fails silently. Use the Play button to check a file.

## Develop

```sh
orca plugin validate .
orca plugin test .         # src/worker.test.ts and src/panel.test.tsx
orca plugin dev watch .    # loads this folder into Orca and prints its logs and reloads; Ctrl-C unloads it
```

`src/worker.ts` decides which sound an event plays and owns the player and the file picker. `src/panel.tsx` is the sidebar panel. `src/protocol.ts` is the contract between them. `orca plugin logs <publisher>.agent-sounds` shows each sound the plugin chose and any playback error.

## License

[MIT](LICENSE)
