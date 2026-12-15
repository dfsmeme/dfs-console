import type { StoryboardPanel } from '@dfs/contracts'

export function voiceOf(panel: Pick<StoryboardPanel, 'lines'>) {
  return panel.lines.map((line) => line.text).join('\n')
}

export function titleAt(panel: Pick<StoryboardPanel, 'name'>, at: number) {
  return panel.name ? `${panelCode(at)} ${panel.name}` : panelCode(at)
}

export function panelCode(at: number) {
  return `P${String(at + 1).padStart(2, '0')}`
}
