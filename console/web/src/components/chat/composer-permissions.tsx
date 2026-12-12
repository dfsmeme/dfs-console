import { localized } from '@dfs/contracts'
import { Menu, MenuPopup, MenuPrimitive, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { ChevronUpIcon } from 'lucide-react'
import { type KeyboardEvent, useId, useRef, useState } from 'react'
import type { PermissionMode, ProviderId } from '../../../../shared/api'
import { composerPermissionsCopy } from '../../copy/components/chat/composer-permissions'
import { useCopy } from '../../lib/language'
import { ComposerControl, ComposerControlIcon, type ComposerControlSize } from './composer-control'
import { modeDescription, runtimeModeConfig, runtimeModeOptions } from './runtime-mode-config'

export function focusCheckedPermission(trigger: HTMLElement | null) {
  const popupId = trigger?.getAttribute('aria-controls')
  const popup = popupId ? document.getElementById(popupId) : null
  popup?.querySelector<HTMLElement>("[data-composer-permissions] [aria-checked='true']")?.focus({ preventScroll: true })
}

function moveAcross(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemradio"]'))
  const index = items.indexOf(document.activeElement as HTMLElement)
  const next = items[index + (event.key === 'ArrowRight' ? 1 : -1)]
  if (index < 0 || !next) return
  event.preventDefault()
  event.stopPropagation()
  next.focus()
}

export function ComposerPermissionsSection({
  permissionMode,
  provider,
  onPermissionModeChange,
}: {
  permissionMode: PermissionMode
  provider: ProviderId
  onPermissionModeChange: (mode: PermissionMode) => void
}) {
  const copy = useCopy(composerPermissionsCopy)

  const [previewMode, setPreviewMode] = useState<PermissionMode | null>(null)
  const shownMode = previewMode ?? permissionMode
  const shown = runtimeModeConfig[shownMode]
  const descriptionId = useId()
  return (
    <div data-composer-permissions className="grid w-72 max-w-full gap-1.5 px-2 py-1.5">
      <div className="font-medium text-muted-foreground text-xs">{copy.permissionMode}</div>
      <MenuPrimitive.RadioGroup
        aria-label={copy.permissionMode}
        value={permissionMode}
        onValueChange={(value: PermissionMode) => {
          if (value !== permissionMode) onPermissionModeChange(value)
        }}
        className="flex rounded-lg bg-input/40 p-0.5"
        onKeyDown={moveAcross}
      >
        {runtimeModeOptions.map((mode) => {
          const { icon: Icon } = runtimeModeConfig[mode]
          const label = localized(runtimeModeConfig[mode].label)
          return (
            <MenuPrimitive.RadioItem
              key={mode}
              value={mode}
              label={label}
              aria-label={label}
              aria-describedby={`${descriptionId}-${mode}`}
              closeOnClick
              data-permission-mode={mode}
              onPointerEnter={() => setPreviewMode(mode)}
              onPointerLeave={() => setPreviewMode(null)}
              onFocus={() => setPreviewMode(mode)}
              onBlur={() => setPreviewMode(null)}
              className="flex h-7 flex-1 cursor-pointer items-center justify-center text-muted-foreground outline-none first:rounded-l-md last:rounded-r-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-checked:bg-input/72 data-checked:text-foreground data-highlighted:text-foreground not-data-checked:data-highlighted:bg-accent sm:h-6"
            >
              <Icon aria-hidden="true" className="size-3.5" />
            </MenuPrimitive.RadioItem>
          )
        })}
      </MenuPrimitive.RadioGroup>
      {runtimeModeOptions.map((mode) => (
        <span key={mode} id={`${descriptionId}-${mode}`} className="sr-only">
          {modeDescription(mode, provider)}
        </span>
      ))}
      <div className="grid gap-0.5" aria-hidden="true">
        <span className={shownMode === permissionMode ? 'text-foreground text-sm' : 'text-muted-foreground text-sm'}>
          {localized(shown.label)}
        </span>
        <span className="min-h-12 break-keep wrap-break-word text-muted-foreground text-xs leading-4">
          {modeDescription(shownMode, provider)}
        </span>
      </div>
    </div>
  )
}

export function ComposerPermissionModeControl({
  permissionMode,
  provider,
  size,
  iconOnly,
  onPermissionModeChange,
}: {
  permissionMode: PermissionMode
  provider: ProviderId
  size: ComposerControlSize
  iconOnly: boolean
  onPermissionModeChange: (mode: PermissionMode) => void
}) {
  const copy = useCopy(composerPermissionsCopy)

  const option = runtimeModeConfig[permissionMode]
  const triggerRef = useRef<HTMLButtonElement>(null)
  return (
    <Menu
      onOpenChangeComplete={(open) => {
        if (open) focusCheckedPermission(triggerRef.current)
      }}
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <MenuTrigger
              render={
                <ComposerControl
                  ref={triggerRef}
                  size={size}
                  className="shrink-0 ps-1.5"
                  aria-label={copy.modeLabel(localized(option.label))}
                  data-permission-mode={permissionMode}
                />
              }
            />
          }
        >
          <ComposerControlIcon icon={option.icon} size={size} />
          {iconOnly ? null : <span>{localized(option.label)}</span>}
        </TooltipTrigger>
        <TooltipPopup side="top" className="max-w-72">
          {copy.modePrefix}
          {localized(option.label)}
        </TooltipPopup>
      </Tooltip>
      <MenuPopup align="end" side="top">
        <ComposerPermissionsSection
          permissionMode={permissionMode}
          provider={provider}
          onPermissionModeChange={onPermissionModeChange}
        />
      </MenuPopup>
    </Menu>
  )
}

export function PickerPermissionsMenu({
  permissionMode,
  provider,
  onPermissionModeChange,
}: {
  permissionMode: PermissionMode
  provider: ProviderId
  onPermissionModeChange: (mode: PermissionMode) => void
}) {
  const copy = useCopy(composerPermissionsCopy)

  const triggerRef = useRef<HTMLButtonElement>(null)
  const current = runtimeModeConfig[permissionMode]
  const CurrentIcon = current.icon
  return (
    <Menu
      onOpenChangeComplete={(open) => {
        if (open) focusCheckedPermission(triggerRef.current)
      }}
    >
      <MenuTrigger
        render={
          <button
            ref={triggerRef}
            type="button"
            data-composer-permissions-trigger
            aria-label={copy.modeLabel(localized(current.label))}
            className="ms-auto flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-muted-foreground text-xs outline-none hover:bg-foreground/[0.09] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-popup-open:bg-foreground/[0.09] data-popup-open:text-foreground"
          />
        }
      >
        <CurrentIcon aria-hidden="true" className="size-3.5" />
        {localized(current.label)}
        <ChevronUpIcon aria-hidden="true" className="size-3" />
      </MenuTrigger>
      <MenuPopup side="top" align="end">
        <ComposerPermissionsSection
          permissionMode={permissionMode}
          provider={provider}
          onPermissionModeChange={onPermissionModeChange}
        />
      </MenuPopup>
    </Menu>
  )
}
