import { copyOf } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { Combobox, ComboboxItem, ComboboxPrimitive } from '@dfs/ui/components/ui/combobox'
import { Toolbar, ToolbarButton } from '@dfs/ui/components/ui/toolbar'
import { Tooltip, TooltipPopup, TooltipProvider, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { cn } from '@dfs/ui/lib/utils'
import { CheckIcon, SearchIcon, StarIcon } from 'lucide-react'
import { type ReactNode, type RefObject, useEffect, useEffectEvent, useRef, useState } from 'react'
import { Kbd } from '@/components/key-hint'
import {
  adjacentTab,
  enterTarget,
  initialTab,
  isMacPlatform,
  JUMP_LIMIT,
  jumpIndex,
  jumpLabel,
  PICKER_PROVIDERS,
  type PickerModel,
  type PickerTab,
  parsePickerKey,
  pickerKey,
  pickerTabs,
  searchModels,
  tabModels,
  tabSwitch,
} from '@/lib/model-picker'
import { codexSignInLabel } from '@/lib/providers'
import { AGY_DEFAULT_MODEL, type ProviderId, type ProviderStatus } from '../../../../shared/api'
import { modelPickerContentCopy } from '../../copy/components/chat/model-picker-content'
import { useCopy } from '../../lib/language'
import { PROVIDER_NAMES, ProviderIcon } from './provider-icons'

export interface PickerProviderState {
  status: ProviderStatus | undefined
  added: boolean
  usable: boolean
}

function providerEmptyLabel(provider: ProviderId, state: PickerProviderState) {
  const name = PROVIDER_NAMES[provider]
  if (!state.usable) return copyOf(modelPickerContentCopy).disabled(name)
  if (!state.status) return copyOf(modelPickerContentCopy).checking(name)
  if (!state.status.installed) return copyOf(modelPickerContentCopy).notInstalled(name)
  if (state.status.loggedIn === false) return copyOf(modelPickerContentCopy).signedOut(name)
  return copyOf(modelPickerContentCopy).noModels(name)
}

function lockedTooltip(provider: ProviderId, locked: ProviderId) {
  return copyOf(modelPickerContentCopy).locked(PROVIDER_NAMES[locked], PROVIDER_NAMES[provider])
}

function SidebarButton({
  selected,
  disabled,
  label,
  tooltip,
  onSelect,
  children,
  tab,
}: {
  selected: boolean
  disabled: boolean
  label: string
  tooltip: string
  onSelect: () => void
  children: ReactNode
  tab: PickerTab
}) {
  const button = (
    <ToolbarButton
      className={cn(
        'relative isolate flex aspect-square w-full cursor-pointer items-center justify-center rounded-md outline-none transition-colors hover:bg-foreground/10 focus-visible:bg-foreground/10',
        disabled && 'cursor-not-allowed opacity-50 hover:bg-transparent',
      )}
      type="button"
      onClick={() => {
        if (!disabled) onSelect()
      }}
      disabled={disabled}
      focusableWhenDisabled
      aria-pressed={selected}
      aria-label={disabled ? tooltip : label}
    >
      {children}
    </ToolbarButton>
  )
  return (
    <div className="relative w-full" data-model-picker-provider={tab}>
      {selected ? (
        <span
          aria-hidden="true"
          data-model-picker-selected-indicator
          className="pointer-events-none absolute top-1/2 right-0 z-10 h-5 w-0.75 -translate-y-1/2 rounded-full bg-primary"
        />
      ) : null}
      <Tooltip>
        {disabled ? (
          <TooltipTrigger render={<span className="relative block w-full" />}>{button}</TooltipTrigger>
        ) : (
          <TooltipTrigger render={button} />
        )}
        <TooltipPopup side="left" sideOffset={8} className="max-w-64">
          {tooltip}
        </TooltipPopup>
      </Tooltip>
    </div>
  )
}

function ModelPickerSidebar({
  tab,
  locked,
  states,
  onSelect,
  onFocusSearch,
}: {
  tab: PickerTab
  locked: ProviderId | null
  states: Record<ProviderId, PickerProviderState>
  onSelect: (tab: PickerTab) => void
  onFocusSearch: () => void
}) {
  const copy = useCopy(modelPickerContentCopy)

  const ordered = locked ? [locked, ...PICKER_PROVIDERS.filter((provider) => provider !== locked)] : PICKER_PROVIDERS
  return (
    <Toolbar
      className="w-11 shrink-0 gap-0 overflow-hidden rounded-none border-0 bg-muted/30 p-0"
      data-model-picker-sidebar
      aria-label={copy.favoritesAndProviders}
      orientation="vertical"
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
        if (event.key !== 'ArrowRight') return
        event.preventDefault()
        onFocusSearch()
      }}
    >
      <div className="h-full w-full overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="relative flex min-h-full flex-col gap-1 p-1">
          <SidebarButton
            tab="favorites"
            selected={tab === 'favorites'}
            disabled={false}
            label={copy.favorites}
            tooltip={copy.favorites}
            onSelect={() => onSelect('favorites')}
          >
            <StarIcon aria-hidden="true" className="size-5 shrink-0 fill-current" />
          </SidebarButton>
          <div className="border-border/70 border-b" aria-hidden="true" />
          {ordered
            .filter((id) => states[id].added)
            .map((provider) => {
              const lockedOut = locked !== null && provider !== locked
              const state = states[provider]
              const disabled = lockedOut || !state.usable
              const tooltip = lockedOut
                ? lockedTooltip(provider, locked)
                : !state.usable
                  ? copy.providerDisabled(PROVIDER_NAMES[provider])
                  : state.status?.problem
                    ? copy.providerProblem(PROVIDER_NAMES[provider], state.status.problem)
                    : PROVIDER_NAMES[provider]
              return (
                <SidebarButton
                  key={provider}
                  tab={provider}
                  selected={tab === provider}
                  disabled={disabled}
                  label={PROVIDER_NAMES[provider]}
                  tooltip={tooltip}
                  onSelect={() => onSelect(provider)}
                >
                  <ProviderIcon provider={provider} className="size-5" badgeClassName="h-3 min-w-3 px-0.5 text-[6px]" />
                </SidebarButton>
              )
            })}
        </div>
      </div>
    </Toolbar>
  )
}

function ModelRow({
  model,
  index,
  selected,
  starOnHover,
  jump,
  onToggleFavorite,
}: {
  model: PickerModel
  index: number
  selected: boolean
  starOnHover: boolean
  jump: string | null
  onToggleFavorite: (model: PickerModel) => void
}) {
  const copy = useCopy(modelPickerContentCopy)

  const usesDefault = model.provider === 'antigravity' && model.id === AGY_DEFAULT_MODEL
  const favoriteLabel = model.favorite ? copy.unfavoriteName(model.name) : copy.favoriteName(model.name)
  return (
    <ComboboxItem
      hideIndicator
      index={index}
      value={model.key}
      data-model-key={model.key}
      className="group relative w-full min-w-0 max-w-full shrink-0 py-0.5 not-data-disabled:hover:bg-foreground/[0.09] data-highlighted:bg-foreground/[0.09] data-highlighted:text-foreground"
    >
      <ProviderIcon provider={model.provider} className="size-4" badgeClassName="border-popover" />
      <div className="flex min-w-0 flex-1 items-center gap-2 text-left">
        <div
          className="min-w-0 font-normal text-sm leading-snug [overflow-wrap:anywhere] @max-[14rem]/models:line-clamp-3"
          title={usesDefault || model.id === model.name ? model.name : `${model.name}\n${model.id}`}
          data-model-name
        >
          {model.name}
          <span className="sr-only">
            {copy.sep}
            {PROVIDER_NAMES[model.provider]}
          </span>
        </div>
        {selected ? <CheckIcon className="size-3.5 shrink-0" aria-label={copy.selected} /> : null}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {!usesDefault && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  size="icon-xs"
                  variant="ghost"
                  className="text-muted-foreground hover:text-foreground"
                  onClick={(event) => {
                    event.stopPropagation()
                    onToggleFavorite(model)
                  }}
                  onKeyDown={(event) => event.stopPropagation()}
                  onPointerDown={(event) => event.stopPropagation()}
                  aria-label={favoriteLabel}
                  data-favorite-toggle
                />
              }
            >
              <StarIcon
                className={cn(
                  'size-3.5 sm:size-3',
                  model.favorite && 'fill-current text-warning',
                  (!model.favorite || starOnHover) &&
                    'opacity-0 in-focus-visible:opacity-100 group-hover:opacity-100 group-data-highlighted:opacity-100 pointer-coarse:opacity-100',
                )}
              />
            </TooltipTrigger>
            <TooltipPopup side="top">{model.favorite ? copy.unfavorite : copy.favorite}</TooltipPopup>
          </Tooltip>
        )}
        {jump ? <Kbd className="@max-[14rem]/models:hidden">{jump}</Kbd> : null}
      </div>
    </ComboboxItem>
  )
}

function preventBaseUIHandler(event: object) {
  ;(event as { preventBaseUIHandler?: () => void }).preventBaseUIHandler?.()
}

function WindowKeyDown({ onKeyDown }: { onKeyDown: (event: KeyboardEvent) => void }) {
  const handle = useEffectEvent(onKeyDown)
  useEffect(() => {
    const listener = (event: KeyboardEvent) => handle(event)
    window.addEventListener('keydown', listener, true)
    return () => window.removeEventListener('keydown', listener, true)
  }, [])
  return null
}

export function ModelPickerContent({
  current,
  entries,
  states,
  locked,
  stacked,
  searchInputRef,
  onPick,
  onToggleFavorite,
  onFocusEffort,
  onRequestClose,
}: {
  current: { provider: ProviderId; model: string }
  entries: Record<ProviderId, PickerModel[]>
  states: Record<ProviderId, PickerProviderState>
  locked: ProviderId | null
  stacked: boolean
  searchInputRef: RefObject<HTMLInputElement | null>
  onPick: (provider: ProviderId, model: string) => void
  onToggleFavorite: (model: PickerModel) => void
  onFocusEffort: () => void
  onRequestClose: () => void
}) {
  const copy = useCopy(modelPickerContentCopy)

  const [query, setQuery] = useState('')
  const [selectedTab, setTab] = useState<PickerTab>(() => initialTab(entries, current.provider, locked))
  const tab =
    selectedTab === 'favorites' || states[selectedTab].usable
      ? selectedTab
      : (PICKER_PROVIDERS.find((id) => states[id].usable) ?? 'favorites')
  const highlighted = useRef<string | null>(null)
  const mac = isMacPlatform(typeof navigator === 'undefined' ? '' : navigator.platform)
  const searching = query.trim().length > 0
  const showCodex = searching || tab === 'favorites' ? current.provider === 'codex' : tab === 'codex'
  const source = showCodex ? codexSignInLabel(states.codex.status) : null
  const visible = searching ? searchModels(entries, query, locked) : tabModels(entries, tab, locked)
  const activeKey = current.model ? pickerKey(current.provider, current.model) : null
  const visibleKeys = visible.map((model) => model.key)
  const jumpKeys = visible.slice(0, JUMP_LIMIT).map((model) => model.key)
  const tabs = pickerTabs(locked, (provider) => states[provider].usable)

  const focusSearch = () => searchInputRef.current?.focus({ preventScroll: true })

  const selectTab = (next: PickerTab) => {
    setTab(next)
    if (window.matchMedia('(pointer: coarse)').matches) return
    requestAnimationFrame(focusSearch)
  }

  const pick = (key: string | null | undefined) => {
    const parsed = key ? parsePickerKey(key) : null
    if (parsed) onPick(parsed.provider, parsed.model)
  }

  const onWindowKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.isComposing) return
    const direction = tabSwitch(event, mac)
    if (direction) {
      event.preventDefault()
      event.stopPropagation()
      setQuery('')
      selectTab(adjacentTab(tabs, tab, direction))
      return
    }
    const index = jumpIndex(event, mac)
    if (index === null) return
    event.preventDefault()
    event.stopPropagation()
    pick(jumpKeys[index])
  }

  const emptyLabel = searching
    ? copy.noMatch
    : tab === 'favorites'
      ? copy.noFavorites
      : providerEmptyLabel(tab, states[tab])

  return (
    <TooltipProvider delay={0}>
      <WindowKeyDown onKeyDown={onWindowKeyDown} />
      <div
        className={cn('relative flex min-h-0 flex-row overflow-hidden', stacked ? 'h-56 w-full' : 'h-full w-full')}
        data-model-picker-content
      >
        {searching ? null : (
          <ModelPickerSidebar
            tab={tab}
            locked={locked}
            states={states}
            onSelect={selectTab}
            onFocusSearch={focusSearch}
          />
        )}
        <Combobox<string>
          inline
          open
          autoHighlight
          items={visibleKeys}
          filteredItems={visibleKeys}
          filter={null}
          value={activeKey}
          onItemHighlighted={(key) => {
            highlighted.current = typeof key === 'string' ? key : null
          }}
          onValueChange={(key) => pick(key)}
        >
          <div
            className={cn(
              '@container/models flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
              !searching && 'border-l border-border/70',
            )}
          >
            <div className="min-w-0 shrink-0 px-3 pt-2.5">
              <div className="relative -translate-y-px border-border/70 border-b pb-1.5 transition-colors focus-within:border-ring">
                <SearchIcon
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1.5 left-0 size-4 shrink-0 text-muted-foreground/55"
                />
                <ComboboxPrimitive.Input
                  ref={searchInputRef}
                  value={query}
                  placeholder={copy.searchPlaceholder}
                  aria-label={copy.search}
                  spellCheck={false}
                  autoComplete="off"
                  className="h-6.5 w-full min-w-0 bg-transparent ps-6 text-base leading-6.5 text-foreground outline-none placeholder:text-muted-foreground/72 sm:text-sm"
                  onChange={(event) => setQuery(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing || event.keyCode === 229) {
                      preventBaseUIHandler(event)
                      event.stopPropagation()
                      return
                    }
                    const plain = !event.altKey && !event.ctrlKey && !event.metaKey
                    if (
                      !searching &&
                      plain &&
                      ((event.key === 'ArrowLeft' && !event.shiftKey && query.length === 0) ||
                        (event.key === 'Tab' && event.shiftKey))
                    ) {
                      const sidebar = event.currentTarget
                        .closest('[data-model-picker-content]')
                        ?.querySelector('[data-model-picker-sidebar]')
                      const button =
                        sidebar?.querySelector<HTMLElement>('[aria-pressed="true"]:not(:disabled)') ??
                        sidebar?.querySelector<HTMLElement>('button:not(:disabled)')
                      if (button) {
                        event.preventDefault()
                        event.stopPropagation()
                        button.focus()
                        return
                      }
                    }
                    if (event.key === 'Escape') {
                      event.preventDefault()
                      event.stopPropagation()
                      onRequestClose()
                      return
                    }
                    if (
                      event.key === 'ArrowRight' &&
                      plain &&
                      !event.shiftKey &&
                      event.currentTarget.selectionStart === query.length
                    ) {
                      event.preventDefault()
                      event.stopPropagation()
                      const key = highlighted.current
                      if (key && key !== activeKey) pick(key)
                      else onFocusEffort()
                      return
                    }
                    const target = event.key === 'Enter' ? enterTarget(highlighted.current, query, visibleKeys) : null
                    if (target) {
                      preventBaseUIHandler(event)
                      event.preventDefault()
                      event.stopPropagation()
                      pick(target)
                      return
                    }
                    event.stopPropagation()
                  }}
                />
              </div>
            </div>
            {source ? <p className="shrink-0 px-3 pt-2 text-muted-foreground text-xs">{source}</p> : null}
            <ComboboxPrimitive.List
              className="scrollbar-gutter-stable flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overflow-x-hidden overscroll-y-contain px-2 py-1.5 empty:hidden"
              data-slot="combobox-list"
            >
              {(key: string, index: number) => {
                const model = visible.find((candidate) => candidate.key === key)
                if (!model) return null
                const jump = jumpKeys.indexOf(key)
                return (
                  <ModelRow
                    key={key}
                    model={model}
                    index={index}
                    selected={key === activeKey}
                    starOnHover={tab === 'favorites' && !searching}
                    jump={jump >= 0 ? jumpLabel(jump, mac) : null}
                    onToggleFavorite={onToggleFavorite}
                  />
                )
              }}
            </ComboboxPrimitive.List>
            {visible.length ? null : (
              <p className="px-3 py-3 text-muted-foreground text-sm" data-model-picker-empty>
                {emptyLabel}
              </p>
            )}
          </div>
        </Combobox>
      </div>
    </TooltipProvider>
  )
}
