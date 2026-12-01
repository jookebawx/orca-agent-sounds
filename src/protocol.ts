// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.

/** One sound: its setting key, its label, and the chosen file ('' when silent). */
export type SoundRow = { key: string; title: string; path: string }

declare module 'orca' {
  interface PluginRequests {
    'sounds.list': { output: { sounds: SoundRow[] } }
    /** Opens the Windows file picker; the choice arrives later as `sounds.changed`. */
    'sounds.browse': { input: { key: string }; output: { ok: true } }
    'sounds.clear': { input: { key: string }; output: { ok: true } }
    'sounds.test': { input: { key: string }; output: { ok: true } }
  }
  interface PluginPanelEvents {
    /** Posted after any sound setting changes, from the panel or from Orca's Settings. */
    'sounds.changed': { sounds: SoundRow[] }
  }
}
