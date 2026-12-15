import { reviewId } from '@dfs/ui/lib/review-entry'
import { useCallback, useRef, useState } from 'react'
import { textAfterSend } from './handoff'
import type { ReviewScope, TextVersion } from './review-store'

function version(text: string): TextVersion {
  return { text, revision: reviewId() }
}

export function useComposerText(scope: ReviewScope, failed: () => void) {
  const [value, setValue] = useState(() => {
    try {
      return scope.readText()
    } catch {
      return version('')
    }
  })
  const latest = useRef(value)
  const write = useCallback(
    (next: TextVersion, expected?: string) => {
      latest.current = next
      setValue(next)
      try {
        scope.saveText(next, expected)
      } catch {
        failed()
      }
    },
    [scope, failed],
  )
  const setText = useCallback(
    (change: string | ((text: string) => string)) => {
      const before = latest.current.text
      const text = typeof change === 'string' ? change : change(before)
      if (text !== before) write(version(text))
    },
    [write],
  )
  const delivered = () => {
    const current = latest.current
    if (!value.text) return
    const next = current.revision === value.revision ? '' : textAfterSend(current.text, value.text)
    if (next !== current.text) write(version(next), current.revision)
  }
  return { text: value.text, setText, delivered }
}
