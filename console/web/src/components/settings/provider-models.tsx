import { ErrorText } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { Input } from '@dfs/ui/components/ui/input'
import { Label } from '@dfs/ui/components/ui/label'
import { Switch } from '@dfs/ui/components/ui/switch'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { cn } from '@dfs/ui/lib/utils'
import { ArrowDownIcon, ArrowUpIcon, PencilIcon, PlusIcon, StarIcon, XIcon } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { saveSetting } from '@/lib/settings'
import {
  type CustomModel,
  type ModelOption,
  type ProviderId,
  providerSettingKey,
  type SettingJson,
} from '../../../../shared/api'
import {
  type DisplayModel,
  displayModels,
  type ModelPreferences,
  modelGroup,
  moveModel,
  toggleAllHidden,
} from '../../../../shared/provider-models'
import { providerModelsCopy } from '../../copy/components/settings/provider-models'
import { useCopy } from '../../lib/language'

const FILTER_THRESHOLD = 8
const CUSTOM_PLACEHOLDERS: Record<ProviderId, string> = {
  claude: 'claude-sonnet-5',
  codex: 'gpt-6.7-codex',
  antigravity: 'gemini-4-neon',
  pi: 'openai/gpt-6.7-mini',
}

function IconButton({
  label,
  tip,
  disabled,
  onClick,
  children,
}: {
  label: string
  tip: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            className="text-muted-foreground hover:text-foreground"
            disabled={disabled}
            onClick={onClick}
            aria-label={label}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipPopup side="top">{tip}</TooltipPopup>
    </Tooltip>
  )
}

function ModelRow({
  model,
  canMoveUp,
  canMoveDown,
  filtering,
  onToggleFavorite,
  onMove,
  onSetHidden,
  onEdit,
  onRemove,
}: {
  model: DisplayModel
  canMoveUp: boolean
  canMoveDown: boolean
  filtering: boolean
  onToggleFavorite: () => void
  onMove: (direction: -1 | 1) => void
  onSetHidden: (hidden: boolean) => void
  onEdit: () => void
  onRemove: () => void
}) {
  const copy = useCopy(providerModelsCopy)

  const switchBlocker = model.custom ? copy.customAlways : model.reported ? null : copy.notReported
  return (
    <div
      data-model-id={model.id}
      className={cn(
        'grid h-8 grid-cols-[1.75rem_minmax(0,1fr)_auto_auto] items-center gap-2 rounded-lg px-2 transition-colors hover:bg-accent',
        model.hidden && 'opacity-50',
      )}
    >
      <IconButton
        label={model.favorite ? copy.unfavoriteName(model.name) : copy.favoriteName(model.name)}
        tip={model.favorite ? copy.unfavorite : copy.favorite}
        onClick={onToggleFavorite}
      >
        <StarIcon className={cn(model.favorite && 'fill-current text-warning opacity-100')} />
      </IconButton>
      <span
        className="flex min-w-0 items-baseline gap-2"
        title={model.name === model.id ? model.id : `${model.name}\n${model.id}`}
      >
        <span
          className={cn(
            'max-w-full shrink-0 truncate text-xs',
            model.hidden ? 'text-muted-foreground' : 'text-foreground/90',
          )}
        >
          {model.name}
        </span>
        {model.name !== model.id ? (
          <code className="truncate font-mono text-[11px] text-muted-foreground/70">{model.id}</code>
        ) : null}
        {model.custom ? <span className="shrink-0 text-[11px] text-muted-foreground/70">{copy.custom}</span> : null}
        {!model.reported && !model.custom ? (
          <span className="shrink-0 text-[11px] text-muted-foreground/70">{copy.unreported}</span>
        ) : null}
      </span>
      <span className="flex shrink-0 items-center justify-end gap-0.5">
        {!model.hidden && !filtering ? (
          <>
            <IconButton
              label={copy.moveUpName(model.name)}
              tip={copy.moveUp}
              disabled={!canMoveUp}
              onClick={() => onMove(-1)}
            >
              <ArrowUpIcon />
            </IconButton>
            <IconButton
              label={copy.moveDownName(model.name)}
              tip={copy.moveDown}
              disabled={!canMoveDown}
              onClick={() => onMove(1)}
            >
              <ArrowDownIcon />
            </IconButton>
          </>
        ) : null}
        {model.custom ? (
          <>
            <IconButton label={copy.renameName(model.id)} tip={copy.rename} onClick={onEdit}>
              <PencilIcon />
            </IconButton>
            <IconButton label={copy.deleteName(model.id)} tip={copy.delete} onClick={onRemove}>
              <XIcon />
            </IconButton>
          </>
        ) : null}
      </span>
      <Tooltip disabled={!switchBlocker}>
        <TooltipTrigger render={<span className="flex shrink-0 items-center" />}>
          <Switch
            checked={!model.hidden}
            disabled={switchBlocker !== null}
            onCheckedChange={(checked) => onSetHidden(!checked)}
            aria-label={copy.showInList(model.name)}
          />
        </TooltipTrigger>
        <TooltipPopup side="top">{switchBlocker}</TooltipPopup>
      </Tooltip>
    </div>
  )
}

function CustomModelNameEditor({
  model,
  onSave,
  onCancel,
}: {
  model: DisplayModel
  onSave: (name: string) => void
  onCancel: () => void
}) {
  const copy = useCopy(providerModelsCopy)

  const [name, setName] = useState(model.name === model.id ? '' : model.name)
  return (
    <div className="mx-2 mt-1 mb-2 flex flex-col gap-3 rounded-xl border bg-muted/40 p-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`custom-model-${model.id}-name`} className="text-muted-foreground text-xs">
          {copy.displayName}
        </Label>
        <Input
          id={`custom-model-${model.id}-name`}
          autoFocus
          value={name}
          onChange={(event) => setName(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              onSave(name.trim() || model.id)
            } else if (event.key === 'Escape') {
              event.preventDefault()
              onCancel()
            }
          }}
          placeholder={model.id}
          spellCheck={false}
          className="sm:w-72"
        />
      </div>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => onSave(name.trim() || model.id)}>
          {copy.save}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          {copy.cancel}
        </Button>
      </div>
    </div>
  )
}

export function ProviderModelsSection({
  provider,
  reported,
  preferences,
}: {
  provider: ProviderId
  reported: ModelOption[]
  preferences: ModelPreferences
}) {
  const copy = useCopy(providerModelsCopy)

  const [filter, setFilter] = useState('')
  const [adding, setAdding] = useState(false)
  const [draftId, setDraftId] = useState('')
  const [draftName, setDraftName] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const scrollTo = useRef<string | null>(null)
  const models = displayModels(reported, preferences)
  const favoriteCount = models.filter((model) => model.favorite).length
  const hiddenCount = models.filter((model) => model.hidden).length
  const showFilter = models.length > FILTER_THRESHOLD
  const query = filter.trim().toLowerCase()
  const filtering = showFilter && query.length > 0
  const visible = filtering
    ? models.filter((model) => model.name.toLowerCase().includes(query) || model.id.toLowerCase().includes(query))
    : models
  const builtIn = models.filter((model) => model.reported && !model.custom)
  const allHidden = builtIn.length > 0 && builtIn.every((model) => model.hidden)

  useEffect(() => {
    const id = scrollTo.current
    if (!id) return
    const row = listRef.current?.querySelector<HTMLElement>(`[data-model-id="${CSS.escape(id)}"]`)
    if (!row) return
    scrollTo.current = null
    row.scrollIntoView({ block: 'nearest' })
  })

  const save = (name: Parameters<typeof providerSettingKey>[1], value: unknown) =>
    saveSetting(providerSettingKey(provider, name), value as SettingJson).catch((caught: Error) =>
      setError(caught.message),
    )

  const toggleFavorite = (id: string) =>
    void save(
      'favoriteModels',
      preferences.favorites.includes(id)
        ? preferences.favorites.filter((candidate) => candidate !== id)
        : [...preferences.favorites, id],
    )

  const setHidden = (id: string, hidden: boolean) =>
    void save(
      'hiddenModels',
      hidden ? [...preferences.hidden, id] : preferences.hidden.filter((candidate) => candidate !== id),
    )

  const move = (id: string, direction: -1 | 1) => {
    const next = moveModel(models, id, direction)
    if (next) void save('modelOrder', next)
  }

  const remove = (id: string) => {
    if (editing === id) setEditing(null)
    void save(
      'customModels',
      preferences.custom.filter((model) => model.id !== id),
    )
    if (preferences.order.includes(id))
      void save(
        'modelOrder',
        preferences.order.filter((candidate) => candidate !== id),
      )
    if (preferences.favorites.includes(id)) {
      void save(
        'favoriteModels',
        preferences.favorites.filter((candidate) => candidate !== id),
      )
    }
  }

  const rename = (id: string, name: string) => {
    void save(
      'customModels',
      preferences.custom.map((model) => (model.id === id ? { ...model, name } : model)),
    ).then(() => setEditing(null))
  }

  const cancelAdd = () => {
    setAdding(false)
    setDraftId('')
    setDraftName('')
    setError(null)
  }

  const add = async () => {
    const id = draftId.trim()
    if (!id) return setError(copy.needId)
    if (id.length > 200) return setError(copy.idTooLong)
    if (reported.some((model) => model.id === id)) return setError(copy.reported)
    if (preferences.custom.some((model) => model.id === id)) return setError(copy.added)
    const next: CustomModel[] = [...preferences.custom, { id, name: draftName.trim() || id }]
    try {
      await saveSetting(providerSettingKey(provider, 'customModels'), next as unknown as SettingJson)
    } catch (caught) {
      setError((caught as Error).message)
      return
    }
    scrollTo.current = id
    setFilter('')
    cancelAdd()
  }

  const onAddKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      cancelAdd()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      void add()
    }
  }

  const groupLabel = (label: string, first: boolean) => (
    <div className={cn('px-2 pb-1.5 text-[11px] text-muted-foreground', first ? 'pt-1' : 'pt-5')}>{label}</div>
  )

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {showFilter ? (
          <Input
            value={filter}
            onChange={(event) => setFilter(event.currentTarget.value)}
            placeholder={copy.filter}
            className="w-56 max-w-full"
            spellCheck={false}
            aria-label={copy.filter}
          />
        ) : null}
        <div className="flex items-center gap-2">
          {builtIn.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              className="text-muted-foreground"
              onClick={() => void save('hiddenModels', toggleAllHidden(models, preferences.hidden))}
            >
              {allHidden ? copy.showAll : copy.hideAll}
            </Button>
          ) : null}
          <span className="text-muted-foreground text-xs">
            {models.length} {copy.models}
            {favoriteCount ? copy.favoriteCount(favoriteCount) : ''}
            {hiddenCount ? copy.hiddenCount(hiddenCount) : ''}
          </span>
        </div>
        {!adding ? (
          <Button
            type="button"
            variant="ghost"
            className="-me-2 ml-auto text-muted-foreground"
            onClick={() => setAdding(true)}
          >
            <PlusIcon />
            {copy.addCustom}
          </Button>
        ) : null}
      </div>
      <div ref={listRef} className="-mx-2 mt-2 overflow-x-hidden">
        {visible.length === 0 ? (
          <p className="px-2 py-2 text-muted-foreground text-xs">{filtering ? copy.noMatch : copy.noModels}</p>
        ) : null}
        {visible.map((model, index) => {
          const group = modelGroup(model)
          const previous = visible[index - 1]
          const starts = previous === undefined || modelGroup(previous) !== group
          const position = models.indexOf(model)
          const before = models[position - 1]
          const after = models[position + 1]
          return (
            <div key={`${provider}:${model.id}`}>
              {starts && favoriteCount > 0 && group === 'favorite' ? groupLabel(copy.favorites, index === 0) : null}
              {starts && favoriteCount > 0 && group === 'visible' ? groupLabel(copy.all, index === 0) : null}
              {starts && group === 'hidden' ? groupLabel(copy.hidden, index === 0) : null}
              <ModelRow
                model={model}
                canMoveUp={!filtering && before !== undefined && modelGroup(before) === group}
                canMoveDown={!filtering && after !== undefined && modelGroup(after) === group}
                filtering={filtering}
                onToggleFavorite={() => toggleFavorite(model.id)}
                onMove={(direction) => move(model.id, direction)}
                onSetHidden={(hidden) => setHidden(model.id, hidden)}
                onEdit={() => setEditing((current) => (current === model.id ? null : model.id))}
                onRemove={() => remove(model.id)}
              />
              {editing === model.id && model.custom ? (
                <CustomModelNameEditor
                  model={model}
                  onSave={(name) => rename(model.id, name)}
                  onCancel={() => setEditing(null)}
                />
              ) : null}
            </div>
          )
        })}
      </div>
      {adding ? (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <Input
            autoFocus
            value={draftId}
            onChange={(event) => {
              setDraftId(event.currentTarget.value)
              setError(null)
            }}
            onKeyDown={onAddKey}
            placeholder={CUSTOM_PLACEHOLDERS[provider]}
            aria-label={copy.customId}
            spellCheck={false}
            className="font-mono text-xs sm:text-xs"
          />
          <Input
            value={draftName}
            onChange={(event) => setDraftName(event.currentTarget.value)}
            onKeyDown={onAddKey}
            placeholder={copy.nameOptional}
            aria-label={copy.customName}
            spellCheck={false}
          />
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" onClick={() => void add()}>
              {copy.add}
            </Button>
            <Button variant="ghost" onClick={cancelAdd}>
              {copy.cancel}
            </Button>
          </div>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-destructive-foreground text-xs">
          <ErrorText text={error} />
        </p>
      ) : null}
    </div>
  )
}
