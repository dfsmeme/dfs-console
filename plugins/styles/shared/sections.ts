import {
  bothOf,
  type LocalizedText,
  STYLE_FIXED_SECTION_NAMES,
  STYLE_LOOK,
  STYLE_OVERVIEW,
  STYLE_SECTION_LIMIT,
} from '@dfs/contracts'
import type { Stage } from './api.ts'

export interface SectionInfo {
  id: string
  name: LocalizedText
  summary: LocalizedText | null
  pluginName: LocalizedText | null
  declared: boolean
}

export const FIXED_SECTIONS: SectionInfo[] = [
  {
    id: STYLE_OVERVIEW,
    name: bothOf(STYLE_FIXED_SECTION_NAMES, 'overview'),
    summary: null,
    pluginName: null,
    declared: true,
  },
  {
    id: STYLE_LOOK,
    name: bothOf(STYLE_FIXED_SECTION_NAMES, 'look'),
    summary: null,
    pluginName: null,
    declared: true,
  },
]

export function overlongSections(sections: Readonly<Record<string, string>>) {
  return Object.entries(sections)
    .map(([id, text]) => ({ id, length: text.trim().length }))
    .filter(({ length }) => length > STYLE_SECTION_LIMIT)
}

export function sectionList(stages: readonly Stage[], present: Iterable<string>): SectionInfo[] {
  const known = [
    ...FIXED_SECTIONS,
    ...stages.map((stage) => ({
      id: stage.id,
      name: stage.name,
      summary: stage.summary,
      pluginName: stage.pluginName,
      declared: true,
    })),
  ]
  const ids = new Set(known.map((section) => section.id))
  const orphans = [...new Set(present)]
    .filter((id) => !ids.has(id))
    .sort()
    .map((id) => ({ id, name: id, summary: null, pluginName: null, declared: false }))
  return [...known, ...orphans]
}
