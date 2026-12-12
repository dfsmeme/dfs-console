import { ErrorText } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { RotateCw } from 'lucide-react'
import { Fragment, useState } from 'react'
import { localCachePanelAfter } from '@/lib/local-cache'
import { restartForSetting } from '@/lib/settings'
import { settingPanels } from '@/lib/settings-sections'
import type { SettingInfo, SettingsSnapshot } from '../../../../shared/api'
import { sectionPluginId } from '../../../../shared/plugin-sections'
import { declaredSettingsCopy } from '../../copy/components/settings/declared-settings'
import { useCopy } from '../../lib/language'
import { LocalCachePanel } from './local-cache-panel'
import { SettingFieldRow } from './setting-field'
import { SettingsRow, SettingsSection } from './settings-layout'

function RestartStatus({ setting }: { setting: SettingInfo }) {
  const copy = useCopy(declaredSettingsCopy)

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pending = setting.pendingRestarts

  const restart = async () => {
    setBusy(true)
    setError(null)
    try {
      await restartForSetting(setting.key)
    } catch (caught) {
      setError((caught as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {pending > 0 ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-warning-foreground">{copy.restartPending(pending)}</p>
          <Button variant="outline" disabled={busy} onClick={() => void restart()}>
            {busy ? <Spinner aria-hidden="true" /> : <RotateCw />}
            {busy ? copy.restarting : copy.restartPlugin}
          </Button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive-foreground">
          <ErrorText text={error} />
        </p>
      ) : null}
    </>
  )
}

export function DeclaredSettingsPanel({
  snapshot,
  section,
}: {
  snapshot: SettingsSnapshot
  section: { id: string; title: string; problem: string | null }
}) {
  const copy = useCopy(declaredSettingsCopy)

  const settings = snapshot.settings.filter((setting) => setting.section === section.id)
  const pluginId = sectionPluginId(section.id)
  const panels = settingPanels(settings, section.title)
  const cacheAfter = localCachePanelAfter(panels)
  return (
    <>
      {section.problem ? (
        <SettingsSection title={section.title}>
          <SettingsRow title={copy.loadFailed} status={<p className="text-warning-foreground">{section.problem}</p>} />
        </SettingsSection>
      ) : null}
      {panels.map((panel, index) => (
        <Fragment key={panel.title}>
          <SettingsSection title={panel.title} data-settings-group={panel.title}>
            {panel.settings.map((setting) => (
              <SettingFieldRow
                key={setting.key}
                setting={setting}
                status={setting.applies === 'restart' ? <RestartStatus setting={setting} /> : undefined}
              />
            ))}
          </SettingsSection>
          {pluginId && index === cacheAfter ? <LocalCachePanel pluginId={pluginId} /> : null}
        </Fragment>
      ))}
    </>
  )
}
