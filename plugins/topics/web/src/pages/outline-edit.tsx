import { BoardDialog } from '@dfs/ui/components/board-dialog'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { IconAction } from '@dfs/ui/components/icon-action'
import { Button } from '@dfs/ui/components/ui/button'
import { Input } from '@dfs/ui/components/ui/input'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { useCopy } from '@dfs/ui/lib/language'
import { Plus, Trash2 } from 'lucide-react'
import { type ReactNode, useId } from 'react'
import { type OutlineView, TITLE_LIMIT, type TopicOutlineInput, type TopicView } from '../../../shared/api'
import { commonCopy } from '../copy/common'
import { topicCopy } from '../copy/topics'
import { reviseOutline } from '../lib/api'
import { useDraft } from '../lib/draft'
import { useAction } from '../parts'

const TEXT_LIMIT = 3000
const SECTIONS_MIN = 2
const SECTIONS_MAX = 12

function Row({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium text-sm">
        {label}
      </label>
      {children(id)}
    </div>
  )
}

function complete({ title, hook, sections, ending }: TopicOutlineInput) {
  return [title, hook, ending, ...sections.flatMap(({ point, evidence }) => [point, evidence])].every((text) =>
    text.trim(),
  )
}

export function OutlineEdit({
  topic,
  version,
  onClose,
}: {
  topic: TopicView
  version: OutlineView
  onClose: () => void
}) {
  const copy = useCopy(topicCopy)
  const common = useCopy(commonCopy)
  const { busy, run } = useAction()
  const { id: _id, ...saved } = version.outline
  const [draft, setDraft] = useDraft<TopicOutlineInput>(`outline:${version.id}`)
  const value = draft ?? saved
  const set = (change: Partial<TopicOutlineInput>) => setDraft({ ...value, ...change })
  const setSection = (at: number, change: Partial<TopicOutlineInput['sections'][number]>) =>
    set({ sections: value.sections.map((section, index) => (index === at ? { ...section, ...change } : section)) })
  const save = (select: boolean) =>
    run(select ? 'select' : 'save', copy.saveFailed, async () => {
      await reviseOutline(topic, version.id, value, select)
      setDraft(null)
      onClose()
    })
  const ready = draft !== null && complete(value)
  return (
    <BoardDialog
      open
      onClose={() => {
        setDraft(null)
        onClose()
      }}
      onEscape={onClose}
      title={copy.editTitle(version.number)}
      testId="outline-edit"
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => {
              setDraft(null)
              onClose()
            }}
          >
            {common.cancel}
          </Button>
          <BusyButton
            variant="outline"
            loading={busy === 'save'}
            disabled={!ready}
            onClick={() => save(false)}
            data-testid="outline-save"
          >
            {copy.saveVersion}
          </BusyButton>
          <BusyButton
            loading={busy === 'select'}
            disabled={!ready}
            onClick={() => save(true)}
            data-testid="outline-save-select"
          >
            {copy.saveSelect}
          </BusyButton>
        </>
      }
    >
      <Row label={copy.title}>
        {(id) => (
          <Input
            id={id}
            value={value.title}
            maxLength={TITLE_LIMIT}
            onChange={(event) => set({ title: event.target.value })}
          />
        )}
      </Row>
      <Row label={copy.hook}>
        {(id) => (
          <Textarea
            id={id}
            value={value.hook}
            maxLength={TEXT_LIMIT}
            onChange={(event) => set({ hook: event.target.value })}
            data-testid="outline-hook"
          />
        )}
      </Row>
      {value.sections.map((section, at) => (
        <fieldset key={copy.section(at + 1)} className="flex flex-col gap-2 rounded-xl border p-3">
          <div className="flex items-center gap-2">
            <span className="flex-1 font-medium text-sm">{copy.section(at + 1)}</span>
            <IconAction
              label={copy.removeSection(at + 1)}
              disabled={value.sections.length <= SECTIONS_MIN}
              onClick={() => set({ sections: value.sections.filter((_, index) => index !== at) })}
            >
              <Trash2 />
            </IconAction>
          </div>
          <Row label={copy.point}>
            {(id) => (
              <Textarea
                id={id}
                value={section.point}
                maxLength={TEXT_LIMIT}
                onChange={(event) => setSection(at, { point: event.target.value })}
              />
            )}
          </Row>
          <Row label={copy.evidence}>
            {(id) => (
              <Textarea
                id={id}
                value={section.evidence}
                maxLength={TEXT_LIMIT}
                onChange={(event) => setSection(at, { evidence: event.target.value })}
              />
            )}
          </Row>
        </fieldset>
      ))}
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        disabled={value.sections.length >= SECTIONS_MAX}
        onClick={() => set({ sections: [...value.sections, { point: '', evidence: '' }] })}
      >
        <Plus />
        {copy.addSection}
      </Button>
      <Row label={copy.ending}>
        {(id) => (
          <Textarea
            id={id}
            value={value.ending}
            maxLength={TEXT_LIMIT}
            onChange={(event) => set({ ending: event.target.value })}
            data-testid="outline-ending"
          />
        )}
      </Row>
    </BoardDialog>
  )
}
