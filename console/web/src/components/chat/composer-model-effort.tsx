import { bothOf, copyOf, type LocalizedText, localized } from '@dfs/contracts'
import { RadioGroupPrimitive, RadioPrimitive } from '@dfs/ui/components/ui/radio-group'
import { TogglePrimitive } from '@dfs/ui/components/ui/toggle'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { cn } from '@dfs/ui/lib/utils'
import { CheckIcon, WorkflowIcon, ZapIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import type { ModelTraits, PermissionMode, ProviderId } from '../../../../shared/api'
import {
  effortChoices,
  effortLabel,
  fitTraits,
  type ModelCapabilities,
  selectedEffort,
} from '../../../../shared/model-traits'
import { composerModelEffortCopy } from '../../copy/components/chat/composer-model-effort'
import { useCopy } from '../../lib/language'
import { PickerPermissionsMenu } from './composer-permissions'

export const FAST_DESCRIPTIONS: Record<ProviderId, LocalizedText> = {
  claude: bothOf(composerModelEffortCopy, 'fastClaude'),
  codex: bothOf(composerModelEffortCopy, 'fastCodex'),
  antigravity: bothOf(composerModelEffortCopy, 'fastAntigravity'),
  pi: bothOf(composerModelEffortCopy, 'fastPi'),
}

export const ULTRACODE_DESCRIPTION = (): string => copyOf(composerModelEffortCopy).ultracode

export const NO_EFFORT_MESSAGE = (): string => copyOf(composerModelEffortCopy).noEffort

export function FastBolt() {
  return <ZapIcon aria-hidden="true" className="size-3 fill-current" />
}

export function describeComposerEffort(
  capabilities: ModelCapabilities | undefined,
  traits: ModelTraits,
  checkEffort = false,
): { suffix: ReactNode; detail: string | null } {
  if (checkEffort && traits.effort) {
    const word = effortLabel(traits.effort)
    return { suffix: <span className="max-w-24 truncate text-muted-foreground">{word}</span>, detail: word }
  }
  if (!capabilities) return { suffix: null, detail: null }
  const fitted = fitTraits(capabilities, traits)
  const effort = capabilities.efforts.length ? selectedEffort(capabilities, fitted.effort) : null
  const word = effort ? effortLabel(effort) : null
  const detail = [
    word,
    fitted.fast ? copyOf(composerModelEffortCopy).fast : null,
    fitted.ultracode ? 'Ultracode' : null,
  ]
    .filter(Boolean)
    .join(' · ')
  if (!word && !fitted.fast && !fitted.ultracode) return { suffix: null, detail: null }
  return {
    detail: detail || null,
    suffix: (
      <span
        data-composer-effort
        className="flex shrink-0 items-center gap-1.5 text-muted-foreground group-hover/model-trigger:text-foreground group-data-popup-open/model-trigger:text-foreground"
      >
        {word ? <span className="max-w-24 truncate">{word}</span> : null}
        {fitted.fast ? <FastBolt /> : null}
        {fitted.ultracode ? <WorkflowIcon aria-hidden="true" className="size-3" /> : null}
      </span>
    ),
  }
}

const COLUMN_ROW =
  'flex h-8 w-full shrink-0 cursor-pointer items-center gap-2 rounded-sm px-2 text-left text-sm text-foreground outline-none hover:bg-foreground/[0.09] focus-visible:bg-foreground/[0.09] data-disabled:cursor-not-allowed data-disabled:opacity-64'

const DEFAULT_EFFORT_VALUE = '__default__'

export function ComposerEffortColumn({
  modelLabel,
  checkEffort,
  capabilities,
  traits,
  onEffortChange,
}: {
  modelLabel: string
  checkEffort: boolean
  capabilities: ModelCapabilities | undefined
  traits: ModelTraits
  onEffortChange: (effort: string | null) => void
}) {
  const copy = useCopy(composerModelEffortCopy)

  const choices = capabilities ? effortChoices(capabilities) : []
  const current = checkEffort ? traits.effort : capabilities ? selectedEffort(capabilities, traits.effort) : null
  if (checkEffort && traits.effort && !choices.some((choice) => choice.value === null))
    choices.unshift({ value: null, label: copy.default, isDefault: true })
  return (
    <>
      <div className="shrink-0 px-3 pt-2.5">
        <div className="flex h-8.25 -translate-y-px items-center gap-2 border-border/70 border-b pb-1.5 text-sm">
          <span className="shrink-0 whitespace-nowrap text-muted-foreground">{copy.effort}</span>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain px-2 py-1.5">
        <p
          className="flex min-h-8 shrink-0 items-center px-1 text-muted-foreground text-xs leading-snug [overflow-wrap:anywhere]"
          data-effort-model
        >
          {modelLabel}
        </p>
        {checkEffort && <p className="px-1 text-muted-foreground text-xs">{copy.checkEffort}</p>}
        {choices.length ? (
          <RadioGroupPrimitive
            aria-label={copy.effort}
            value={current ?? DEFAULT_EFFORT_VALUE}
            onValueChange={(value) => onEffortChange(value === DEFAULT_EFFORT_VALUE ? null : String(value))}
            className="flex flex-col gap-0.5"
          >
            {choices.map((choice) => {
              const selected = choice.value === current
              return (
                <RadioPrimitive.Root
                  key={choice.value ?? DEFAULT_EFFORT_VALUE}
                  value={choice.value ?? DEFAULT_EFFORT_VALUE}
                  data-effort-row
                  data-effort-level
                  className={COLUMN_ROW}
                >
                  <span className="min-w-0 flex-1 truncate">{choice.label}</span>
                  {choice.isDefault && choice.value !== null ? (
                    <span className="text-muted-foreground/70 text-xs" data-effort-default>
                      {copy.default}
                    </span>
                  ) : null}
                  {selected ? <CheckIcon aria-hidden="true" className="size-3.5" /> : null}
                </RadioPrimitive.Root>
              )
            })}
          </RadioGroupPrimitive>
        ) : checkEffort ? null : (
          <div className="flex min-h-8 items-center px-2 text-muted-foreground text-sm">{NO_EFFORT_MESSAGE()}</div>
        )}
      </div>
    </>
  )
}

const FOOTER_SEGMENT =
  'flex h-7 cursor-pointer items-center justify-center gap-1 px-2 text-muted-foreground text-xs outline-none first:rounded-l-md last:rounded-r-md hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-checked:bg-input/72 data-checked:text-foreground data-pressed:bg-input/72 data-pressed:text-foreground sm:h-6'

function CostTip({ children, tip }: { children: ReactNode; tip: string }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="flex" />}>{children}</TooltipTrigger>
      <TooltipPopup side="top" className="max-w-72">
        {tip}
      </TooltipPopup>
    </Tooltip>
  )
}

function SpeedControl({
  provider,
  fast,
  onChange,
}: {
  provider: ProviderId
  fast: boolean
  onChange: (fast: boolean) => void
}) {
  const copy = useCopy(composerModelEffortCopy)

  return (
    <CostTip tip={localized(FAST_DESCRIPTIONS[provider])}>
      <RadioGroupPrimitive
        aria-label={copy.speed}
        value={fast ? 'fast' : 'standard'}
        onValueChange={(value) => onChange(value === 'fast')}
        className="flex rounded-lg bg-input/40 p-0.5"
      >
        {(['standard', 'fast'] as const).map((speed) => (
          <RadioPrimitive.Root key={speed} value={speed} data-speed={speed} className={FOOTER_SEGMENT}>
            {speed === 'fast' ? <FastBolt /> : null}
            {speed === 'fast' ? copy.fast : copy.standard}
          </RadioPrimitive.Root>
        ))}
      </RadioGroupPrimitive>
    </CostTip>
  )
}

function UltracodeControl({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <CostTip tip={ULTRACODE_DESCRIPTION()}>
      <div className="flex rounded-lg bg-input/40 p-0.5">
        <TogglePrimitive pressed={on} onPressedChange={onChange} data-ultracode className={FOOTER_SEGMENT}>
          <WorkflowIcon aria-hidden="true" className="size-3" />
          Ultracode
        </TogglePrimitive>
      </div>
    </CostTip>
  )
}

export function ComposerPickerFooter({
  provider,
  capabilities,
  traits,
  permissionMode,
  onTraitsChange,
  onPermissionModeChange,
}: {
  provider: ProviderId
  capabilities: ModelCapabilities | undefined
  traits: ModelTraits
  permissionMode: PermissionMode
  onTraitsChange: (traits: Partial<ModelTraits>) => void
  onPermissionModeChange: (mode: PermissionMode) => void
}) {
  return (
    <div className={cn('flex flex-wrap items-center gap-2 border-border/70 border-t bg-muted/40 px-3 py-2')}>
      {capabilities?.fast ? (
        <SpeedControl provider={provider} fast={traits.fast} onChange={(fast) => onTraitsChange({ fast })} />
      ) : null}
      {capabilities?.ultracode ? (
        <UltracodeControl on={traits.ultracode} onChange={(ultracode) => onTraitsChange({ ultracode })} />
      ) : null}
      <PickerPermissionsMenu
        permissionMode={permissionMode}
        provider={provider}
        onPermissionModeChange={onPermissionModeChange}
      />
    </div>
  )
}
