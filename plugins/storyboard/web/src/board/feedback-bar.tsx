import { ChoiceSelect } from '@dfs/ui/components/choice-select'
import { Button } from '@dfs/ui/components/ui/button'
import { Input } from '@dfs/ui/components/ui/input'
import { useCopy } from '@dfs/ui/lib/language'
import { registerUnsaved } from '@dfs/ui/lib/page-version'
import { saveOnEnter } from '@dfs/ui/lib/review'
import { MessageSquarePlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { feedbackCopy } from '../copy/board/feedback'
import type { Comment } from './comments'

type Scope = 'panels' | 'whole'

export function FeedbackBar({
  picked,
  current,
  onKeep,
}: {
  picked: readonly string[]
  current: { id: string; code: string }
  onKeep: (draft: Omit<Comment, 'id'>) => Promise<boolean>
}) {
  const copy = useCopy(feedbackCopy)
  const [scope, setScope] = useState<Scope>('panels')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const ready = text.trim()
  const typed = ready !== ''
  useEffect(() => (typed ? registerUnsaved(() => true) : undefined), [typed])
  const keep = () => {
    if (busy || !ready) return
    const targets = scope === 'whole' ? [] : picked.length ? picked : [current.id]
    setBusy(true)
    void onKeep({ targets, text: ready, effect: null })
      .then((kept) => {
        if (kept) setText('')
      })
      .finally(() => setBusy(false))
  }
  return (
    <form
      className="flex shrink-0 items-center gap-1.5 border-t bg-background px-2 py-1.5 @min-[700px]:px-4"
      onSubmit={(event) => {
        event.preventDefault()
        keep()
      }}
      data-testid="feedback-bar"
    >
      <ChoiceSelect
        value={scope}
        choices={[
          { value: 'panels', label: picked.length ? copy.picked(picked.length) : copy.current(current.code) },
          { value: 'whole', label: copy.whole },
        ]}
        label={copy.target}
        className="w-auto shrink-0"
        testId="feedback-scope"
        onChange={(value) => setScope(value === 'whole' ? 'whole' : 'panels')}
      />
      <Input
        size="sm"
        className="min-w-0 flex-1"
        value={text}
        readOnly={busy}
        placeholder={copy.placeholder}
        aria-label={copy.placeholder}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => saveOnEnter(event, keep)}
        data-testid="feedback-text"
      />
      <Button
        type="submit"
        size="sm"
        variant="outline"
        disabled={busy || !ready}
        aria-label={copy.save}
        title={copy.save}
        data-testid="feedback-save"
      >
        <MessageSquarePlus />
        <span className="@max-[660px]:hidden">{copy.save}</span>
      </Button>
    </form>
  )
}
