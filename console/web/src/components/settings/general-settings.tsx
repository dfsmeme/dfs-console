import { localized } from '@dfs/contracts'
import { DESKTOP_BRIDGE, type DesktopBridge, desktopWindow } from '@dfs/contracts/desktop'
import { Button } from '@dfs/ui/components/ui/button'
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@dfs/ui/components/ui/select'
import { Switch } from '@dfs/ui/components/ui/switch'
import { cn } from '@dfs/ui/lib/utils'
import { useState } from 'react'
import { useTheme } from '@/components/theme-provider'
import {
  allowNotify,
  disableNotify,
  enableNotify,
  NOTIFY_DENIED,
  NOTIFY_NEEDS_PERMISSION,
  NOTIFY_UNDELIVERED,
  type NotifyResult,
  useNotifyState,
} from '@/lib/notify'
import { DEFAULT_THEME, isTheme, THEME_OPTIONS } from '@/lib/theme'
import type { SettingsSnapshot } from '../../../../shared/api'
import { CONSOLE_SETTINGS } from '../../../../shared/api'
import { generalSettingsCopy } from '../../copy/components/settings/general-settings'
import { useCopy } from '../../lib/language'
import { ProvidersOverviewRow } from './provider-updates'
import { SettingFieldRow } from './setting-field'
import { SettingResetButton, SettingsRow, SettingsSection } from './settings-layout'

function ThemeRow() {
  const copy = useCopy(generalSettingsCopy)

  const { theme, stored, preview, setTheme } = useTheme()
  const [failed, setFailed] = useState(false)
  const current = stored ?? DEFAULT_THEME
  const label = localized(THEME_OPTIONS.find((option) => option.value === current)?.label ?? current)
  const save = (next: typeof stored) => setFailed(!setTheme(next))
  return (
    <SettingsRow
      data-setting="theme"
      title={copy.theme}
      resetAction={
        stored !== null && stored !== DEFAULT_THEME ? (
          <SettingResetButton label={copy.theme} onClick={() => save(null)} />
        ) : null
      }
      status={
        preview || failed ? (
          <>
            {preview ? (
              <p>
                {copy.previewPrefix}
                {theme} {copy.previewSuffix}
              </p>
            ) : null}
            {failed ? (
              <p role="alert" className="text-destructive-foreground">
                {copy.saveFailed}
              </p>
            ) : null}
          </>
        ) : null
      }
      control={
        <div className="w-full @min-[32rem]/settings-row:w-40">
          <Select
            value={current}
            onValueChange={(value) => {
              if (isTheme(value) && value !== current) save(value)
            }}
          >
            <SelectTrigger className="w-full min-w-0" aria-label={copy.theme}>
              <SelectValue>{label}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {THEME_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.value === DEFAULT_THEME
                    ? copy.defaultOption(localized(option.label))
                    : localized(option.label)}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
      }
    />
  )
}

function NotifyRow() {
  const copy = useCopy(generalSettingsCopy)

  const { support, enabled, permission, undelivered } = useNotifyState()
  const openSystemSettings = desktopWindow()?.openNotifySettings
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const on = support.ok && enabled
  const askable = on && permission === 'default'
  const problem = !support.ok
    ? support.reason
    : (error ??
      (on && permission === 'denied'
        ? NOTIFY_DENIED()
        : askable
          ? NOTIFY_NEEDS_PERMISSION()
          : on && undelivered
            ? NOTIFY_UNDELIVERED()
            : null))
  const run = async (action: () => NotifyResult | Promise<NotifyResult>) => {
    setError(null)
    setBusy(true)
    const result = await action()
    setBusy(false)
    if (!result.ok) setError(result.error)
  }
  return (
    <SettingsRow
      data-setting="notify"
      title={copy.notify}
      inline={!askable && !openSystemSettings}
      description={openSystemSettings ? copy.notifyDescMac : undefined}
      status={
        problem ? (
          <p role="alert" className={support.ok && !askable ? 'text-destructive-foreground' : undefined}>
            {problem}
          </p>
        ) : null
      }
      control={
        <div className="flex flex-wrap items-center gap-3">
          {askable ? (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => void run(allowNotify)}>
              {copy.allowNotify}
            </Button>
          ) : null}
          {openSystemSettings ? (
            <Button variant="outline" size="sm" onClick={() => void openSystemSettings().catch(() => {})}>
              {copy.openNotifySettings}
            </Button>
          ) : null}
          <Switch
            checked={on}
            disabled={!support.ok || busy}
            aria-label={copy.notify}
            className={cn(!support.ok && 'data-disabled:data-unchecked:bg-foreground/20 data-disabled:opacity-80')}
            onCheckedChange={(checked) => void run(checked ? enableNotify : disableNotify)}
          />
        </div>
      }
    />
  )
}

export function GeneralSettingsPanel({ snapshot }: { snapshot: SettingsSnapshot }) {
  const copy = useCopy(generalSettingsCopy)

  const find = (key: string) => snapshot.settings.find((setting) => setting.key === key)
  const language = find(CONSOLE_SETTINGS.language)
  const autoTitles = find(CONSOLE_SETTINGS.autoTitles)
  const predictions = find(CONSOLE_SETTINGS.composerPredictions)
  const machineName = find(CONSOLE_SETTINGS.machineName)
  const openConnections = (globalThis as { [DESKTOP_BRIDGE]?: DesktopBridge })[DESKTOP_BRIDGE]?.openConnections
  return (
    <>
      <SettingsSection title={copy.client}>
        <ThemeRow />
        <NotifyRow />
        {openConnections ? (
          <SettingsRow
            title={copy.paired}
            control={
              <Button variant="outline" size="sm" onClick={() => void openConnections()}>
                {copy.connections}
              </Button>
            }
          />
        ) : null}
      </SettingsSection>
      {language || machineName ? (
        <SettingsSection title={copy.console}>
          {language ? <SettingFieldRow setting={language} /> : null}
          {machineName ? <SettingFieldRow setting={machineName} /> : null}
        </SettingsSection>
      ) : null}
      <SettingsSection title={copy.agents}>
        {autoTitles ? <SettingFieldRow setting={autoTitles} /> : null}
        {predictions ? <SettingFieldRow setting={predictions} /> : null}
        <ProvidersOverviewRow />
      </SettingsSection>
    </>
  )
}
