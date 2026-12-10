import {
  BUILD_STATUS_LABELS,
  type BuildStatus,
  bothOf,
  copyOf,
  DESIGN_STATUS_LABELS,
  type DesignStatus,
  type LocalizedText,
  localized,
} from '@dfs/contracts'
import { Badge } from '@/components/ui/badge'
import type { PanelView } from '../../../shared/api'
import { buildStatusCopy } from '../copy/board/build-status'
import { useCopy } from '../lib/language'
import { MarkTip, shownOf, TipBody, TipLine } from './mark-tip'
import type { PickEvent } from './table-cells'

type Tone = 'secondary' | 'info' | 'success' | 'warning' | 'error'
type Staged = Pick<PanelView, 'build' | 'design'>
type Level = 'panel' | 'shot'

export const BUILD_TONE: Record<BuildStatus, Tone> = {
  none: 'secondary',
  built: 'success',
  stale: 'error',
}

export const DESIGN_TONE: Record<DesignStatus, Tone> = {
  rough: 'secondary',
  designed: 'info',
  stale: 'warning',
}

const DESIGN_NOTES: Record<DesignStatus, Record<Level, LocalizedText>> = {
  rough: { panel: bothOf(buildStatusCopy, 'roughPanel'), shot: bothOf(buildStatusCopy, 'roughShot') },
  designed: { panel: bothOf(buildStatusCopy, 'designedPanel'), shot: bothOf(buildStatusCopy, 'designedShot') },
  stale: { panel: bothOf(buildStatusCopy, 'stalePanel'), shot: bothOf(buildStatusCopy, 'staleShot') },
}

function buildNote(status: BuildStatus, level: Level) {
  if (status === 'built')
    return level === 'panel' ? copyOf(buildStatusCopy).builtPanel : copyOf(buildStatusCopy).builtShot
  if (status === 'stale') return copyOf(buildStatusCopy).builtStale
  return copyOf(buildStatusCopy).notBuilt
}

export interface StageMark {
  key: string
  label: string
  tone: Tone
  note: (level: Level) => string
  changes: readonly string[]
}

export function stageMarks(panel: Staged): StageMark[] {
  const { build } = panel
  const { status } = panel.design
  const marks: StageMark[] = []
  if (build)
    marks.push({
      key: `build-${build.status}`,
      label: copyOf(BUILD_STATUS_LABELS)[build.status],
      tone: BUILD_TONE[build.status],
      note: (level) => buildNote(build.status, level),
      changes: build.status === 'stale' ? build.changes : [],
    })
  if (!build || status === 'stale')
    marks.push({
      key: `design-${status}`,
      label: copyOf(DESIGN_STATUS_LABELS)[status],
      tone: DESIGN_TONE[status],
      note: (level) => localized(DESIGN_NOTES[status][level]),
      changes: status === 'stale' ? panel.design.changes : [],
    })
  return marks
}

function StageTip({ mark, level }: { mark: StageMark; level: Level }) {
  const copy = useCopy(buildStatusCopy)

  const { shown, rest } = shownOf(mark.changes)
  return (
    <TipBody
      title={mark.label}
      note={mark.note(level)}
      lines={shown.map((line) => <TipLine key={line}>{line}</TipLine>)}
      more={rest ? copy.more(rest) : null}
    />
  )
}

export function StageMarks({
  panel,
  tips,
}: {
  panel: Staged
  tips?: { level: Level; onPick: (event: PickEvent) => void }
}) {
  return stageMarks(panel).map((mark) => {
    const badge = (
      <Badge variant={mark.tone} data-testid="stage-mark" data-stage={mark.key}>
        {mark.label}
      </Badge>
    )
    if (!tips)
      return (
        <span key={mark.key} className="flex">
          {badge}
        </span>
      )
    return (
      <MarkTip key={mark.key} tip={<StageTip mark={mark} level={tips.level} />} onPick={tips.onPick}>
        <span className="pointer-events-auto relative z-10 flex">{badge}</span>
      </MarkTip>
    )
  })
}
