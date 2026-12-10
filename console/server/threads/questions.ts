import { copyOf } from '@dfs/contracts'
import type { Question, QuestionAnswer } from '../../shared/api.ts'
import { questionsCopy } from '../copy/threads/questions.ts'

export const ANSWERS_MISMATCH = (): string => copyOf(questionsCopy).mismatch

function cleanText(value: string | null) {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

export function cleanAnswer(answer: QuestionAnswer): QuestionAnswer {
  return {
    picked: [...new Set(answer.picked)],
    other: cleanText(answer.other),
    note: cleanText(answer.note),
  }
}

export function answersProblem(questions: readonly Question[], answers: readonly QuestionAnswer[] | undefined) {
  if (!answers || answers.length !== questions.length) return ANSWERS_MISMATCH()
  for (const [index, question] of questions.entries()) {
    const answer = cleanAnswer(answers[index] as QuestionAnswer)
    const labels = new Set(question.options.map((option) => option.label))
    if (answer.picked.some((label) => !labels.has(label))) return ANSWERS_MISMATCH()
    const count = answer.picked.length + (answer.other ? 1 : 0)
    if (!count) return copyOf(questionsCopy).unanswered(question.header)
    if (!question.multiSelect && count > 1) return copyOf(questionsCopy).singleChoice(question.header)
  }
  return null
}
