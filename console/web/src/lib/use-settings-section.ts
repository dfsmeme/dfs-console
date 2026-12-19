import { usePathname } from './router'
import { useSettings } from './settings'
import { parseSettingsPath, pendingSettingsGroup, settingsSectionState, settingsSections } from './settings-sections'
import { useStorage } from './storage'

export function useSettingsSection() {
  const path = parseSettingsPath(usePathname())
  const { snapshot, error } = useSettings()
  const storage = useStorage()
  const sections = settingsSections(snapshot)
  const state = settingsSectionState({
    section: path?.section,
    sections,
    snapshot,
    settingsError: error,
    storageReady: Boolean(storage.status),
    storageError: storage.error,
  })
  return { path, snapshot, sections, pending: pendingSettingsGroup(snapshot, error), state }
}
