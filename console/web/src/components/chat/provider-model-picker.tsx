import { copyOf } from '@dfs/contracts'
import { Popover, PopoverPopup, PopoverTrigger } from '@dfs/ui/components/ui/popover'
import { cn } from '@dfs/ui/lib/utils'
import { Bot } from 'lucide-react'
import { useRef, useState } from 'react'
import {
  modelCapabilities,
  PICKER_PANEL_PADDING,
  type PickerChoice,
  type PickerModel,
  pickerEntries,
  pickerLayout,
  providerUsable,
} from '@/lib/model-picker'
import { codexSignInLabel, useProviderPreferences } from '@/lib/providers'
import { useMediaQuery } from '@/lib/router'
import { saveSetting } from '@/lib/settings'
import {
  AGY_DEFAULT_MODEL,
  type ModelTraits,
  PROVIDER_IDS,
  type ProviderId,
  type ProviderStatus,
  providerSettingKey,
} from '../../../../shared/api'
import { providerModelPickerCopy } from '../../copy/components/chat/provider-model-picker'
import { useCopy } from '../../lib/language'
import { ComposerControl, type ComposerControlSize } from './composer-control'
import type { ModelLabel } from './composer-footer-layout'
import { ComposerEffortColumn, ComposerPickerFooter, describeComposerEffort } from './composer-model-effort'
import { ModelPickerContent, type PickerProviderState } from './model-picker-content'
import { PROVIDER_NAMES, ProviderIcon } from './provider-icons'

export function modelLabel(
  providers: readonly ProviderStatus[] | null,
  provider: ProviderId,
  model: string,
  custom: readonly { id: string; name: string }[] = [],
) {
  if (provider === 'antigravity' && model === AGY_DEFAULT_MODEL) return copyOf(providerModelPickerCopy).agyDefault
  const status = providers?.find((candidate) => candidate.id === provider)
  return (
    status?.models.find((candidate) => candidate.id === model)?.name ??
    custom.find((candidate) => candidate.id === model)?.name ??
    model
  )
}

function focusEffort(popup: HTMLElement | null, rows: 'levels' | 'any') {
  const column = popup?.querySelector('[data-model-picker-effort]')
  const level =
    column?.querySelector<HTMLElement>('[data-effort-level][aria-checked="true"]:not(:disabled)') ??
    column?.querySelector<HTMLElement>('[data-effort-level]:not(:disabled)')
  const row = level ?? (rows === 'any' ? column?.querySelector<HTMLElement>('[data-effort-row]:not(:disabled)') : null)
  row?.focus({ preventScroll: true })
  row?.scrollIntoView({ block: 'nearest' })
}

export function ProviderModelPicker({
  choice,
  providers,
  lockedProvider,
  size,
  labelLevel = 'full',
  onChoice,
}: {
  choice: PickerChoice
  providers: ProviderStatus[] | null
  lockedProvider: ProviderId | null
  size: ComposerControlSize
  labelLevel?: ModelLabel
  onChoice: (choice: Partial<PickerChoice>) => void
}) {
  const copy = useCopy(providerModelPickerCopy)

  const preferences = useProviderPreferences()
  const coarse = useMediaQuery('(pointer: coarse)')
  const [open, setOpen] = useState(false)
  const [panel, setPanel] = useState<{ element: Element; width: number } | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popupRef = useRef<HTMLDivElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const { provider, model } = choice
  const label = modelLabel(providers, provider, model, preferences[provider].custom) || PROVIDER_NAMES[provider]
  const capabilities = modelCapabilities(providers, provider, model)
  const traits: ModelTraits = { effort: choice.effort, fast: choice.fast, ultracode: choice.ultracode }
  const checkEffort =
    provider === 'antigravity' &&
    (!capabilities?.efforts.length || Boolean(traits.effort && !capabilities.efforts.includes(traits.effort)))
  const effort = describeComposerEffort(capabilities, traits, checkEffort)
  const settings = Object.fromEntries(
    PROVIDER_IDS.map((id) => [id, { enabled: preferences[id].enabled, preferences: preferences[id] }]),
  ) as Record<ProviderId, { enabled: boolean; preferences: (typeof preferences)[ProviderId] }>
  const entries = pickerEntries(providers, settings, { provider, model }, lockedProvider === null)
  const states = Object.fromEntries(
    PROVIDER_IDS.map((id) => {
      const status = providers?.find((candidate) => candidate.id === id)
      return [id, { status, added: preferences[id].added, usable: providerUsable(status, settings[id]) }]
    }),
  ) as Record<ProviderId, PickerProviderState>
  const layout = pickerLayout(panel?.width ?? null)
  const { stacked } = layout

  const changeOpen = (next: boolean) => {
    setOpen(next)
    if (!next) return
    const element = triggerRef.current?.closest('[data-chat-panel]')
    setPanel(element ? { element, width: element.clientWidth } : null)
  }

  const pick = (nextProvider: ProviderId, nextModel: string) => {
    onChoice({ provider: nextProvider, model: nextModel })
    requestAnimationFrame(() => requestAnimationFrame(() => focusEffort(popupRef.current, 'levels')))
  }

  const toggleFavorite = (target: PickerModel) => {
    const favorites = preferences[target.provider].favorites
    const next = favorites.includes(target.id) ? favorites.filter((id) => id !== target.id) : [...favorites, target.id]
    void saveSetting(providerSettingKey(target.provider, 'favoriteModels'), next).catch(() => {})
  }

  const choose = !lockedProvider && !states[provider].usable
  const source = codexSignInLabel(states[provider].status)
  const ariaLabel = choose
    ? copy.choose
    : [copy.modelLabel(PROVIDER_NAMES[provider], label), effort.detail, source].filter(Boolean).join(copy.labelSep)

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger
        ref={triggerRef}
        render={
          <ComposerControl
            size={size}
            data-chat-provider-model-picker
            aria-label={ariaLabel}
            title={choose ? copy.choose : [label, effort.detail, source].filter(Boolean).join(' · ')}
            data-label-level={labelLevel}
            className={cn(
              'group/model-trigger justify-between whitespace-nowrap data-popup-open:bg-accent data-popup-open:text-foreground',
              labelLevel === 'full' ? 'shrink' : 'shrink-0',
              size === 'sm' && 'pe-2',
            )}
          />
        }
      >
        <span className={cn('flex min-w-0 flex-1 items-center', size === 'xs' ? 'gap-1' : 'gap-1.5')}>
          {choose ? (
            <Bot className="size-4" />
          ) : (
            <ProviderIcon provider={provider} className={size === 'xs' ? 'size-3.5' : 'size-4'} />
          )}
          {labelLevel === 'full' ? (
            <span className="min-w-0 max-w-56 flex-1 truncate" data-chat-provider-model-picker-label>
              {choose ? copy.choose : label}
            </span>
          ) : null}
          {choose || labelLevel === 'icon' ? null : effort.suffix}
        </span>
      </PopoverTrigger>
      <PopoverPopup
        ref={popupRef}
        side="top"
        align="end"
        collisionBoundary={panel?.element}
        collisionPadding={PICKER_PANEL_PADDING}
        collisionAvoidance={{ side: 'shift', align: 'shift' }}
        initialFocus={coarse ? popupRef : searchInputRef}
        className="overflow-hidden [&>[data-slot=popover-viewport]]:p-0"
        data-model-picker
        data-model-picker-layout={stacked ? 'stacked' : 'wide'}
      >
        <div className="flex max-h-(--available-height) flex-col" style={{ width: layout.width }}>
          <div className={cn('flex min-h-0', stacked ? 'flex-col' : 'h-86.5')}>
            <div className={cn('flex min-h-0 min-w-0 bg-muted/40', stacked ? 'shrink' : 'h-full flex-1')}>
              <ModelPickerContent
                current={{ provider, model }}
                entries={entries}
                states={states}
                locked={lockedProvider}
                stacked={stacked}
                searchInputRef={searchInputRef}
                onPick={pick}
                onToggleFavorite={toggleFavorite}
                onFocusEffort={() => focusEffort(popupRef.current, 'any')}
                onRequestClose={() => setOpen(false)}
              />
            </div>
            {!choose ? (
              <section
                aria-label={copy.effort}
                data-model-picker-effort
                className={cn(
                  'flex min-h-0 flex-col border-border/70 bg-muted/40',
                  stacked ? 'max-h-64 w-full shrink border-t' : 'shrink-0 border-l',
                )}
                style={stacked ? undefined : { width: layout.effortWidth }}
                onKeyDownCapture={(event) => {
                  if (event.key !== 'ArrowLeft' || event.altKey || event.ctrlKey || event.metaKey) return
                  event.preventDefault()
                  event.stopPropagation()
                  searchInputRef.current?.focus()
                }}
              >
                <ComposerEffortColumn
                  modelLabel={label}
                  checkEffort={checkEffort}
                  capabilities={capabilities}
                  traits={traits}
                  onEffortChange={(next) => onChoice({ effort: next })}
                />
              </section>
            ) : null}
          </div>
          {!choose ? (
            <ComposerPickerFooter
              provider={provider}
              capabilities={capabilities}
              traits={traits}
              permissionMode={choice.permissionMode}
              onTraitsChange={(next) => onChoice(next)}
              onPermissionModeChange={(permissionMode) => onChoice({ permissionMode })}
            />
          ) : null}
        </div>
      </PopoverPopup>
    </Popover>
  )
}
