import { copyOf } from '@dfs/contracts'
import type { TestRecord } from '../shared/api.ts'
import { materialCopy } from './copy/material.ts'

export const MATERIAL_BRIEF_LIMIT = 12_000

export function clock(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

export function testLines(test: TestRecord) {
  const copy = copyOf(materialCopy)
  return [
    copy.goal(test.goal),
    ...(test.url ? [copy.page(test.url)] : []),
    ...(test.app ? [copy.app(test.app)] : []),
    copy.passed(test.passed),
    ...test.steps.map((step, at) =>
      copy.step(at + 1, step.at === null ? '' : clock(step.at), step.action, step.result),
    ),
  ]
}

export function materialText(material: {
  text: string
  source?: string | null
  scope?: string | null
  note?: string | null
  test?: TestRecord | null
}) {
  const copy = copyOf(materialCopy)
  const lines = [
    material.text.trim(),
    ...(material.source ? [copy.source(material.source)] : []),
    ...(material.scope ? [copy.scope(material.scope)] : []),
    ...(material.note ? [copy.use(material.note)] : []),
    ...(material.test ? testLines(material.test) : []),
  ]
  const text = lines.join('\n')
  return text.length > MATERIAL_BRIEF_LIMIT ? `${text.slice(0, MATERIAL_BRIEF_LIMIT - 1)}…` : text
}
