import { copyOf } from '@dfs/contracts'
import type { Question, QuestionAnswer } from '../../../shared/api'
import { questionDraftCopy } from '../copy/lib/question-draft'

export interface QuestionDraft {
  picked: string[]
  otherOn: boolean
  other: string
  note: string
}

export interface AnswerSheet {
  drafts: QuestionDraft[]
  current: number
}

export function retainAnswers(sheets: Map<string, AnswerSheet>, pending: readonly { approvalId: string }[] | null) {
  if (!pending || !sheets.size) return sheets
  const keep = new Set(pending.map((entry) => entry.approvalId))
  const remaining = [...sheets].filter(([id]) => keep.has(id))
  return remaining.length === sheets.size ? sheets : new Map(remaining)
}

export function emptyDrafts(questions: readonly Question[]): QuestionDraft[] {
  return questions.map(() => ({ picked: [], otherOn: false, other: '', note: '' }))
}

export function pickOption(draft: QuestionDraft, question: Question, label: string): QuestionDraft {
  if (!question.multiSelect) return { ...draft, picked: [label], otherOn: false }
  const picked = draft.picked.includes(label)
    ? draft.picked.filter((value) => value !== label)
    : question.options.map((option) => option.label).filter((value) => value === label || draft.picked.includes(value))
  return { ...draft, picked }
}

export function pickOther(draft: QuestionDraft, question: Question): QuestionDraft {
  if (!question.multiSelect) return { ...draft, picked: [], otherOn: true }
  return { ...draft, otherOn: !draft.otherOn }
}

export function isAnswered(draft: QuestionDraft) {
  return draft.picked.length > 0 || (draft.otherOn && draft.other.trim().length > 0)
}

export function answeredCount(drafts: readonly QuestionDraft[]) {
  return drafts.filter(isAnswered).length
}

export function draftAnswers(drafts: readonly QuestionDraft[]): QuestionAnswer[] {
  return drafts.map((draft) => ({
    picked: draft.picked,
    other: draft.otherOn ? draft.other.trim() || null : null,
    note: draft.note.trim() || null,
  }))
}

export function shownPreview(question: Question, draft: QuestionDraft, focused: string | null) {
  if (question.multiSelect) return null
  const withPreview = question.options.filter((option) => option.preview)
  if (!withPreview.length) return null
  const label = focused ?? draft.picked[0] ?? null
  const option = question.options.find((candidate) => candidate.label === label) ?? withPreview[0]
  return { label: option?.label ?? '', text: option?.preview ?? '' }
}

export function answerSummary(answer: QuestionAnswer) {
  const parts = [
    ...answer.picked.map((label) => optionLabel(label).text),
    ...(answer.other ? [copyOf(questionDraftCopy).other(answer.other)] : []),
  ]
  return parts.join(copyOf(questionDraftCopy).listSep)
}

export const RECOMMENDED_MARK =
  /^\s*[\uff08(]\s*(?:\u63a8\u8350|recommended)\s*[)\uff09]\s*|\s*[\uff08(]\s*(?:\u63a8\u8350|recommended)\s*[)\uff09]\s*$/i

export function optionLabel(label: string) {
  const recommended = RECOMMENDED_MARK.test(label)
  return { text: recommended ? label.replace(RECOMMENDED_MARK, '').trim() : label, recommended }
}
