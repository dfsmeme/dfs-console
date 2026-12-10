import { localized } from '@dfs/contracts'
import { useEffect, useState } from 'react'
import { useTheme } from '@/components/theme-provider'
import { Button } from '@/components/ui/button'
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/api'
import { disableNotify, enableNotify, NOTIFY_DENIED, NOTIFY_DISMISSED, useNotifyState } from '@/lib/notify'
import { DEFAULT_THEME, isTheme, THEME_OPTIONS } from '@/lib/theme'
import { cn } from '@/lib/utils'
import type { DesktopInfo, SettingsSnapshot } from '../../../../shared/api'
import { CONSOLE_SETTINGS } from '../../../../shared/api'
import { generalSettingsCopy } from '../../copy/components/settings/general-settings'
import { useCopy } from '../../lib/language'
import { ProvidersOverviewRow } from './provider-settings'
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

  const { support, enabled, permission } = useNotifyState()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const on = support.ok && enabled && permission === 'granted'
  const problem = !support.ok
    ? support.reason
    : (error ??
      (enabled && permission === 'denied'
        ? NOTIFY_DENIED()
        : enabled && permission === 'default'
          ? NOTIFY_DISMISSED()
          : null))
  const change = async (checked: boolean) => {
    setError(null)
    if (!checked) {
      disableNotify()
      return
    }
    setBusy(true)
    const result = await enableNotify()
    setBusy(false)
    if (!result.ok) setError(result.error)
  }
  return (
    <SettingsRow
      data-setting="notify"
      title={copy.notify}
      description={copy.notifyDesc}
      status={
        problem ? (
          <p role="alert" className={support.ok ? 'text-destructive-foreground' : undefined}>
            {problem}
          </p>
        ) : null
      }
      control={
        <Switch
          checked={on}
          disabled={!support.ok || busy}
          aria-label={copy.notify}
          className={cn(!support.ok && 'data-disabled:data-unchecked:bg-foreground/20 data-disabled:opacity-80')}
          onCheckedChange={(checked) => void change(checked)}
        />
      }
    />
  )
}

function DesktopRoleRow() {
  const copy = useCopy(generalSettingsCopy)

  const [desktop, setDesktop] = useState(false)
  const [state, setState] = useState<{ kind: 'idle' | 'asked' } | { kind: 'failed'; error: string }>({ kind: 'idle' })
  useEffect(() => {
    let live = true
    api<DesktopInfo>('/api/desktop')
      .then((info) => {
        if (live) setDesktop(info.desktop)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  if (!desktop) return null
  const ask = () => {
    api('/api/desktop/switch-to-client', { method: 'POST' })
      .then(() => setState({ kind: 'asked' }))
      .catch((error: Error) => setState({ kind: 'failed', error: error.message }))
  }
  return (
    <SettingsRow
      data-setting="desktop-role"
      title={copy.role}
      description={copy.roleDesc}
      status={
        state.kind === 'asked' ? (
          <p>{copy.confirmShown}</p>
        ) : state.kind === 'failed' ? (
          <p role="alert" className="text-destructive-foreground">
            {state.error}
          </p>
        ) : null
      }
      control={
        <Button variant="outline" size="sm" onClick={ask} data-desktop-switch-client>
          {copy.toClient}
        </Button>
      }
    />
  )
}

export function GeneralSettingsPanel({ snapshot }: { snapshot: SettingsSnapshot }) {
  const copy = useCopy(generalSettingsCopy)

  const find = (key: string) => snapshot.settings.find((setting) => setting.key === key)
  const newProjectsDir = find(CONSOLE_SETTINGS.newProjectsDir)
  const tailnet = find(CONSOLE_SETTINGS.tailnet)
  const lanDirect = find(CONSOLE_SETTINGS.lanDirect)
  const language = find(CONSOLE_SETTINGS.language)
  return (
    <>
      <SettingsSection title={copy.appearance}>
        {language ? <SettingFieldRow setting={language} /> : null}
        <ThemeRow />
      </SettingsSection>
      <SettingsSection title={copy.notifications}>
        <NotifyRow />
      </SettingsSection>
      <SettingsSection title={copy.agents}>
        <ProvidersOverviewRow />
      </SettingsSection>
      {newProjectsDir ? (
        <SettingsSection title={copy.newProjects}>
          <SettingFieldRow setting={newProjectsDir} />
        </SettingsSection>
      ) : null}
      {tailnet || lanDirect ? (
        <SettingsSection title={copy.connection}>
          {tailnet ? <SettingFieldRow setting={tailnet} /> : null}
          {lanDirect ? <SettingFieldRow setting={lanDirect} /> : null}
          <DesktopRoleRow />
        </SettingsSection>
      ) : null}
    </>
  )
}
