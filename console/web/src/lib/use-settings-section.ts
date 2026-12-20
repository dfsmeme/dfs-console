import { usePathname } from './router'
import { useSettings } from './settings'
import { parseSettingsPath, settingsGroups, settingsSectionState } from './settings-sections'
import { useStorage } from './storage'

export function useSettingsSection() {
  const path = parseSettingsPath(usePathname())
  const { snapshot, error } = useSettings()
  const storage = useStorage()
  const groups = settingsGroups(snapshot, error)
  const state = settingsSectionState({
    section: path?.section,
    sections: groups.flatMap((group) => group.sections),
    snapshot,
    settingsError: error,
    storageReady: Boolean(storage.status),
    storageError: storage.error,
  })
  return { path, snapshot, groups, state }
}
