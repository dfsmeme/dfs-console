import { copyOf, localized } from '@dfs/contracts'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { ItemMenu, ItemMenuEntry, ItemMenuTitle } from '@dfs/ui/components/item-menu'
import { Badge } from '@dfs/ui/components/ui/badge'
import { ContextMenuGroup, ContextMenuSeparator } from '@dfs/ui/components/ui/context-menu'
import { Input } from '@dfs/ui/components/ui/input'
import { Progress } from '@dfs/ui/components/ui/progress'
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@dfs/ui/components/ui/select'
import { focusStop, keepFocus } from '@dfs/ui/lib/keep-focus'
import { useCopy } from '@dfs/ui/lib/language'
import { useContextMenu } from '@dfs/ui/lib/use-context-menu'
import { cn } from '@dfs/ui/lib/utils'
import { Expand, Music, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { FileDropArea } from '@/components/file-drop-area'
import { exampleUrl } from '@/lib/api'
import { CAPTION_LIMIT, MATERIAL_EXAMPLE_KEPT, type StyleExample } from '../../../shared/api'
import type { SectionInfo } from '../../../shared/sections'
import { examplesCopy } from '../copy/library/examples'
import { captionProblem, type Draft, type ExampleMeta, metaOf } from './draft'

const NO_SECTION = '-'
const EXAMPLE_MENU_ATTR = 'data-example-menu'
export const EXAMPLE_ACCEPT = 'image/*,video/*,audio/*'

function dropReason(example: StyleExample, lockReason: string | null, busy: boolean) {
  if (example.source === 'materials') return MATERIAL_EXAMPLE_KEPT()
  return lockReason ?? (busy ? copyOf(examplesCopy).processing : null)
}

function ExampleMenu({
  menu,
  styleId,
  examples,
  lockReason,
  busy,
  onDrop,
}: {
  menu: ReturnType<typeof useContextMenu>
  styleId: string
  examples: readonly StyleExample[]
  lockReason: string | null
  busy: boolean
  onDrop: (id: string) => void
}) {
  const copy = useCopy(examplesCopy)

  return (
    <ItemMenu menu={menu.menu} close={menu.close} focusBack={menu.focusBack} testId="example">
      {(state) => {
        const example = examples.find((candidate) => candidate.id === state.value)
        if (!example) return null
        return (
          <>
            <ItemMenuTitle title={example.caption || example.name} hint={example.name} />
            <ContextMenuSeparator />
            <ContextMenuGroup>
              <ItemMenuEntry
                icon={Expand}
                label={copy.viewLarge}
                action="view"
                href={exampleUrl(styleId, example.id)}
              />
            </ContextMenuGroup>
            <ContextMenuSeparator />
            <ContextMenuGroup>
              <ItemMenuEntry
                icon={Trash2}
                label={copy.remove}
                action="delete"
                destructive
                disabled={dropReason(example, lockReason, busy)}
                onRun={() => onDrop(example.id)}
              />
            </ContextMenuGroup>
          </>
        )
      }}
    </ItemMenu>
  )
}

function Media({ styleId, example }: { styleId: string; example: StyleExample }) {
  const url = exampleUrl(styleId, example.id)
  if (example.kind === 'image')
    return (
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="block aspect-video overflow-hidden bg-muted"
        data-example-image
      >
        <img src={url} alt={example.caption || example.name} loading="lazy" className="size-full object-contain" />
      </a>
    )
  if (example.kind === 'video')
    return (
      <video src={url} controls preload="metadata" className="aspect-video w-full bg-black" data-example-video>
        <track kind="captions" />
      </video>
    )
  return (
    <div className="flex aspect-video flex-col items-center justify-center gap-3 bg-muted px-3">
      <Music className="size-6 text-muted-foreground/64" aria-hidden="true" />
      <audio src={url} controls preload="metadata" className="w-full" data-example-audio>
        <track kind="captions" />
      </audio>
    </div>
  )
}

function ExampleCard({
  styleId,
  example,
  selected,
  meta,
  sections,
  readOnly,
  busy,
  onMeta,
  onDrop,
}: {
  styleId: string
  example: StyleExample
  selected: boolean
  meta: ExampleMeta
  sections: readonly SectionInfo[]
  readOnly: boolean
  busy: boolean
  onMeta: (meta: ExampleMeta) => void
  onDrop: () => void
}) {
  const copy = useCopy(examplesCopy)

  const problem = captionProblem(meta.caption)
  const sectionName = localized(sections.find((section) => section.id === meta.section)?.name ?? meta.section)
  const card = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (selected) card.current?.scrollIntoView({ block: 'center' })
  }, [selected])
  return (
    <li
      ref={card}
      className={cn(
        'flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card shadow-xs/5 outline-none focus-visible:ring-2 focus-visible:ring-ring',
        selected && 'border-primary ring-2 ring-primary/24',
      )}
      aria-current={selected || undefined}
      {...focusStop}
      data-example={example.id}
      data-example-kind={example.kind}
      data-example-source={example.source}
      {...{ [EXAMPLE_MENU_ATTR]: example.id }}
    >
      <Media styleId={styleId} example={example} />
      <div className="flex min-w-0 flex-col gap-2 p-3">
        <div className="flex min-w-0 items-center gap-1.5">
          {example.counter ? (
            <Badge variant="error" className="shrink-0" data-example-counter>
              {copy.negative}
            </Badge>
          ) : null}
          <span className="min-w-0 flex-1 truncate text-muted-foreground text-xs" title={example.name}>
            {example.name}
          </span>
          {readOnly || example.source === 'materials' ? null : (
            <BusyButton
              size="icon-xs"
              variant="ghost"
              className="-me-1 shrink-0"
              aria-label={copy.removeExample(example.name)}
              disabled={busy}
              onClick={onDrop}
              data-drop-example
            >
              <X />
            </BusyButton>
          )}
        </div>
        <Input
          value={meta.caption}
          readOnly={readOnly}
          placeholder={copy.caption}
          aria-label={copy.caption}
          aria-invalid={problem ? true : undefined}
          maxLength={CAPTION_LIMIT + 50}
          autoComplete="off"
          onChange={(event) => onMeta({ ...meta, caption: event.currentTarget.value })}
          data-example-caption
        />
        {problem ? <p className="text-destructive-foreground text-xs">{problem}</p> : null}
        <Select
          value={meta.section ?? NO_SECTION}
          disabled={readOnly}
          onValueChange={(value) => onMeta({ ...meta, section: value === NO_SECTION || !value ? null : String(value) })}
        >
          <SelectTrigger className="w-full min-w-0" aria-label={copy.section} data-example-section>
            <SelectValue>{sectionName ? copy.inSection(sectionName) : copy.noSection}</SelectValue>
          </SelectTrigger>
          <SelectPopup alignItemWithTrigger={false}>
            <SelectItem value={NO_SECTION}>{copy.noSection}</SelectItem>
            {sections.map((section) => (
              <SelectItem key={section.id} value={section.id}>
                {localized(section.name)}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </div>
    </li>
  )
}

export function ExamplesTab({
  styleId,
  selected = null,
  examples,
  draft,
  sections,
  lockReason,
  busy,
  progress,
  error,
  onMeta,
  onAdd,
  onDrop,
}: {
  styleId: string
  selected?: string | null
  examples: readonly StyleExample[]
  draft: Draft
  sections: readonly SectionInfo[]
  lockReason: string | null
  busy: boolean
  progress: number | null
  error: string | null
  onMeta: (id: string, meta: ExampleMeta) => void
  onAdd: (files: File[]) => void
  onDrop: (id: string) => void
}) {
  const copy = useCopy(examplesCopy)

  const input = useRef<HTMLInputElement>(null)
  const menu = useContextMenu(EXAMPLE_MENU_ATTR)
  const readOnly = lockReason !== null
  return (
    <FileDropArea
      ref={keepFocus}
      tabIndex={-1}
      accept={EXAMPLE_ACCEPT}
      multiple
      disabled={readOnly || busy}
      onFiles={onAdd}
      className="flex min-w-0 flex-col gap-3"
      aria-label={copy.examples}
      data-examples={examples.length}
    >
      {readOnly ? null : (
        <div className="flex flex-wrap items-center gap-3">
          <BusyButton
            variant="outline"
            loading={busy}
            onClick={() => input.current?.click()}
            data-focus-stop
            data-pick-examples
          >
            <Plus />
            {copy.add}
          </BusyButton>
          {progress !== null ? (
            <Progress
              value={Math.round(progress * 100)}
              className="w-40"
              aria-label={copy.uploading}
              data-example-progress
            />
          ) : null}
          <input
            ref={input}
            type="file"
            multiple
            accept={EXAMPLE_ACCEPT}
            className="hidden"
            data-examples-input
            onChange={(event) => {
              const files = [...(event.currentTarget.files ?? [])]
              event.currentTarget.value = ''
              if (files.length) onAdd(files)
            }}
          />
        </div>
      )}
      {error ? (
        <p className="break-keep text-destructive-foreground text-xs wrap-break-word" role="alert" data-examples-error>
          {error}
        </p>
      ) : null}
      {examples.length ? (
        <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(min(16rem,100%),1fr))] gap-3 p-0">
          {examples.map((example) => (
            <ExampleCard
              key={example.id}
              styleId={styleId}
              example={example}
              selected={example.id === selected}
              meta={metaOf(draft, example)}
              sections={sections}
              readOnly={readOnly}
              busy={busy}
              onMeta={(meta) => onMeta(example.id, meta)}
              onDrop={() => onDrop(example.id)}
            />
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground text-sm">{copy.none}</p>
      )}
      <ExampleMenu
        menu={menu}
        styleId={styleId}
        examples={examples}
        lockReason={lockReason}
        busy={busy}
        onDrop={onDrop}
      />
    </FileDropArea>
  )
}
