import { copyOf } from '@dfs/contracts'
import { mediaProblemTextCopy } from '../copy/editor/media-problem-text'
export interface MediaProblem {
  path: string
  text: string
}

export function mediaProblemText(path: string, missing: boolean, detail: string | null) {
  return missing
    ? copyOf(mediaProblemTextCopy).notFound(path)
    : copyOf(mediaProblemTextCopy).cantPlay(path, detail ?? '')
}

export function addProblem(problems: readonly MediaProblem[], next: MediaProblem): MediaProblem[] {
  return problems.some((problem) => problem.path === next.path) ? [...problems] : [...problems, next]
}
