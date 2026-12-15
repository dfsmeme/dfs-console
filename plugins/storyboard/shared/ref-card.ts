import { copyOf, type RefKind, refHandoffId } from '@dfs/contracts'
import { refCardAgentText } from './agent-text/ref-card.ts'
import type { PanelView } from './api.ts'
import { titleAt, voiceOf } from './panel-text.ts'

const HEAD_CHARS = 80

function head(text: string) {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > HEAD_CHARS ? `${line.slice(0, HEAD_CHARS)}…` : line
}

export interface RefCard {
  kind: RefKind
  title: string
  text: string
  handoff: string
}

export function refCard(panels: readonly Pick<PanelView, 'id' | 'name' | 'lines'>[], id: string): RefCard | null {
  const say = copyOf(refCardAgentText)
  const at = panels.findIndex((panel) => panel.id === id)
  const panel = panels[at]
  if (!panel) return null
  const voice = head(voiceOf(panel))
  const lines = [
    say.panelIntro(at + 1, panel.name),
    say.idLine(panel.id),
    ...(voice ? [say.voiceLine(voice)] : []),
    say.toolNote,
  ]
  return {
    kind: 'panel',
    title: titleAt(panel, at),
    text: lines.join('\n'),
    handoff: refHandoffId('panel', panel.id),
  }
}
