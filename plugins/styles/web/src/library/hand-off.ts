import {
  copyOf as agentCopy,
  ambientLanguage,
  copyOf,
  type Language,
  listSeparator,
  localized,
  STYLE_CURATION_AUDIENCE,
} from '@dfs/contracts'
import type { DraftDetail, MaterialChanges, StaleSection, StyleDetail } from '../../../shared/api'
import { formatBytes } from '../../../shared/bytes'
import type { SectionInfo } from '../../../shared/sections'
import { handOffAgentText } from '../agent-text/library/hand-off'
import { handOffCopy } from '../copy/library/hand-off'
import { isUsageEmpty } from './draft'

const say = () => agentCopy(handOffAgentText)

export const HANDED_OFF_TITLE = (): string => copyOf(handOffCopy).handedOff
export const DRAFT_LABEL = (): string => copyOf(handOffCopy).draft
export const CHECK_LABEL = (): string => copyOf(handOffCopy).check
export const SKILL_LINE = (): string => say().k36
export const CHECK_LINE = (): string => say().k35

export function usageHandoff(style: StyleDetail, sections: readonly SectionInfo[]) {
  const stages = sections.filter((section) => section.pluginName).map((section) => localized(section.name))
  const empty = isUsageEmpty(style.sections)
  const lines = [
    say().k39(style.name, empty ? say().k34 : ''),
    say().k33(style.id),
    say().k32(style.materials.files),
    say().k31(style.examples.length),
    ...(stages.length ? [say().k38(stages.join(say().k30))] : []),
    say().k29(SKILL_LINE()),
  ]
  return { title: copyOf(handOffCopy).style(style.name), text: lines.join('\n'), handoff: `style-task-${style.id}` }
}

export function staleText(stale: Pick<StaleSection, 'files' | 'chapters'>, language: Language = ambientLanguage()) {
  const copy = copyOf(handOffCopy, language)
  return [...stale.files, ...stale.chapters.map(copy.quoted)].join(listSeparator(language))
}

export function checkHandoff(style: StyleDetail, sections: readonly SectionInfo[]) {
  const names = new Map(sections.map((section) => [section.id, localized(section.name)]))
  const order = new Map(sections.map((section, index) => [section.id, index]))
  const rank = (id: string) => order.get(id) ?? sections.length
  const stale = [...style.staleUsage].sort((a, b) => rank(a.section) - rank(b.section))
  const change = style.materialsChange
  const lines = [
    say().k28(style.name),
    say().k27(style.id),
    ...(change ? [say().k26(change.from, change.to)] : []),
    ...stale.map((stale) => say().k25(names.get(stale.section) ?? stale.section, staleText(stale))),
    say().k24(CHECK_LINE()),
  ]
  return { title: copyOf(handOffCopy).style(style.name), text: lines.join('\n'), handoff: `style-task-${style.id}` }
}

export const CURATE_SKILL = (): string => say().k23
export const IMPORT_LINE = (): string => say().k22
export const PACKAGE_LINE = (): string => say().k21

function changeCounts(changes: MaterialChanges) {
  const parts = [
    changes.added.length ? say().k20(changes.added.length) : '',
    changes.removed.length ? say().k19(changes.removed.length) : '',
    changes.changed.length ? say().k18(changes.changed.length) : '',
  ].filter(Boolean)
  return parts.length ? parts.join(say().k17) : say().k16
}

function restoredLine(restored: DraftDetail['restored']) {
  const held = restored.filter((file) => !file.changed).length
  const changed = restored.length - held
  const parts = [held ? say().k15(held) : '', changed ? say().k14(changed) : '']
  return say().k37(restored.length, parts.filter(Boolean).join(say().k13))
}

export const RESUME_LINE = (): string => say().k12

export const CURATION_STOPPED_NOTE = (): string => copyOf(handOffCopy).interrupted

export function curationHandoff(draft: DraftDetail, resume = false) {
  const originals = say().k11(draft.originals.files, formatBytes(draft.originals.bytes), draft.source)
  const lines =
    draft.kind === 'import'
      ? [
          say().k10(draft.name),
          say().k9(draft.id),
          say().k8(originals),
          ...(resume ? [RESUME_LINE()] : []),
          say().k7(CURATE_SKILL(), IMPORT_LINE()),
        ]
      : [
          say().k6(draft.name),
          say().k5(draft.id, draft.base),
          say().k4(originals),
          ...(draft.originalsChange ? [say().k3(changeCounts(draft.originalsChange))] : []),
          ...(draft.carried.length ? [say().k2(draft.carried.length)] : []),
          ...(draft.review.length ? [say().k1(draft.review.length)] : []),
          ...(draft.restored.length ? [restoredLine(draft.restored)] : []),
          ...(resume ? [RESUME_LINE()] : []),
          say().k0(CURATE_SKILL(), PACKAGE_LINE()),
        ]
  return {
    title: copyOf(handOffCopy).curate(draft.name),
    text: lines.join('\n'),
    stoppedNote: CURATION_STOPPED_NOTE(),
    audience: STYLE_CURATION_AUDIENCE,
  }
}
