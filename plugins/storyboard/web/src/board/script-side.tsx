import { copyOf } from '@dfs/contracts'
import { AutoField } from '@dfs/ui/components/auto-field'
import { Field, Side } from '@dfs/ui/components/side'
import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { MessageSquarePlus } from 'lucide-react'
import type { StoryboardState } from '../../../shared/api'
import { scriptSideAgentText } from '../agent-text/board/script-side'
import { scriptSideCopy } from '../copy/board/script-side'
import type { BoardWrite } from './use-board'

export const SPLIT_SCRIPT = {
  ok: true as const,
  get title() {
    return copyOf(scriptSideCopy).splitTitle
  },
  get text() {
    return copyOf(scriptSideAgentText).splitText
  },
}

export function placeUnplaced(sentences: readonly string[]) {
  return {
    ok: true as const,
    title: copyOf(scriptSideCopy).placeTitle(sentences.length),
    text: [copyOf(scriptSideAgentText).placeText, sentences.map((sentence) => `- ${sentence}`).join('\n')].join('\n\n'),
  }
}

export function UnplacedList({ sentences }: { sentences: readonly string[] }) {
  return (
    <ul className="flex flex-col gap-1 text-sm" data-testid="unplaced">
      {[...new Set(sentences)].map((sentence) => (
        <li key={sentence} className="wrap-anywhere">
          {sentence}
        </li>
      ))}
    </ul>
  )
}

export function ScriptSide({
  state,
  disabled,
  write,
  onClose,
  onCompose,
}: {
  state: StoryboardState
  disabled: boolean
  write: BoardWrite
  onClose: () => void
  onCompose: (composed: typeof SPLIT_SCRIPT) => void
}) {
  const copy = useCopy(scriptSideCopy)

  const { script, unplaced, panels } = state
  const hasScript = script.trim() !== ''
  return (
    <Side testId="script-side" title={copy.script} onClose={onClose}>
      <Field label={copy.script}>
        <AutoField
          value={script}
          version={state.version}
          disabled={disabled}
          label={copy.script}
          onSave={(value, version) =>
            write([{ op: 'update_board', version, script: value }], copy.editScript, { quietConflict: true })
          }
          testId="script-text"
        />
      </Field>
      {hasScript && panels.length === 0 ? (
        <Button disabled={disabled} onClick={() => onCompose(SPLIT_SCRIPT)} data-testid="script-split">
          <MessageSquarePlus />
          {copy.handSplit}
        </Button>
      ) : null}
      {hasScript && panels.length > 0 && unplaced.length ? (
        <Field
          label={copy.unplaced(unplaced.length)}
          extra={
            <Button
              variant="outline"
              size="xs"
              disabled={disabled}
              onClick={() => onCompose(placeUnplaced(unplaced))}
              data-testid="script-place"
            >
              <MessageSquarePlus />
              {copy.handFill}
            </Button>
          }
        >
          <UnplacedList sentences={unplaced} />
        </Field>
      ) : null}
    </Side>
  )
}
