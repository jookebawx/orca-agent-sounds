// Pick, test or silence the sound for each event.
// No build step: Orca strips the types and compiles the JSX when the panel loads.
import {
  atom,
  Button,
  Callout,
  IconButton,
  plugin,
  read,
  Row,
  set,
  Spinner,
  Stack,
  Text,
  type PanelContext
} from 'orca'
import type { SoundRow } from './protocol'

/** What the worker last reported; null until it answers. */
const sounds = atom<SoundRow[] | null>(null)
const problem = atom<string | null>(null)

const fileName = (path: string) => path.split(/[\\/]/).pop() || path

function ask(request: 'sounds.browse' | 'sounds.clear' | 'sounds.test', key: string): void {
  set(problem, null)
  plugin.request(request, { key }).catch((err: unknown) => set(problem, err instanceof Error ? err.message : String(err)))
}

/** Runs once before the first render; what it pushes to `subscriptions` ends with the panel. */
export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('sounds.changed', (payload) => set(sounds, payload.sounds)))
  void plugin.request('sounds.list').then((answer) => set(sounds, answer.sounds))
}

export default function Panel() {
  const list = read(sounds)
  const error = read(problem)
  if (!list) return <Spinner label="Loading sounds" />
  return (
    <Stack gap="md">
      {error ? <Callout tone="danger" title="Something went wrong">{error}</Callout> : null}
      {list.map((sound) => (
        <Stack gap="xs">
          <Text weight="medium">{sound.title}</Text>
          <Text muted size="xs" truncate>{sound.path ? fileName(sound.path) : 'Silent'}</Text>
          <Row gap="xs">
            <Button size="xs" variant="outline" icon="folder" onPress={() => ask('sounds.browse', sound.key)}>
              Browse…
            </Button>
            <IconButton size="xs" variant="ghost" icon="play" label={`Test ${sound.title}`} disabled={!sound.path} onPress={() => ask('sounds.test', sound.key)} />
            <IconButton size="xs" variant="ghost" icon="close" label={`Silence ${sound.title}`} disabled={!sound.path} onPress={() => ask('sounds.clear', sound.key)} />
          </Row>
        </Stack>
      ))}
      <Text muted size="xs">mp3, wav, m4a and similar files work. A silent event plays nothing.</Text>
    </Stack>
  )
}
