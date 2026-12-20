import { DESKTOP_BRIDGE, type DesktopBridge } from '@dfs/contracts/desktop'
import type { SourceSelection } from '../../../shared/api'
import { MEDIA_EXTENSIONS } from '../../../shared/media'
import type { DeviceSelection } from './scan'

export function desktopPaths(device: DeviceSelection) {
  try {
    const bridge = (window.parent as Window & { [DESKTOP_BRIDGE]?: DesktopBridge })[DESKTOP_BRIDGE]
    if (!bridge || !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return null
    return device.files.map(({ file, folderPath }) => {
      const absolute = bridge.pathForFile(file).replaceAll('\\', '/')
      const rel = folderPath?.includes('/') ? folderPath.slice(folderPath.indexOf('/') + 1) : file.name
      if (
        !absolute.endsWith(`/${folderPath ?? file.name}`) ||
        !MEDIA_EXTENSIONS.includes(file.name.slice(file.name.lastIndexOf('.')).toLowerCase())
      )
        return null
      return { root: absolute.slice(0, -rel.length - 1), rel, loose: !folderPath }
    })
  } catch {
    return null
  }
}

export function sourceSelections(
  files: { root: string; rel: string; loose: boolean }[],
  selected: ReadonlySet<number>,
) {
  const groups = new Map<string, { selection: SourceSelection; excluded: string[] }>()
  for (const [i, { root, rel, loose }] of files.entries()) {
    const key = JSON.stringify([root, loose])
    let group = groups.get(key)
    if (!group) {
      group = { selection: { root, selected: [], scope: { trees: [], files: [], top: false } }, excluded: [] }
      groups.set(key, group)
    }
    if (selected.has(i)) {
      group.selection.selected.push(rel)
      if (loose) group.selection.scope.files.push(rel)
    } else group.excluded.push(rel)
  }
  const result: SourceSelection[] = []
  for (const { selection, excluded } of groups.values()) {
    const { scope, selected } = selection
    if (!selected.length) continue
    result.push(selection)
    if (scope.files.length) continue
    if (!excluded.length) {
      scope.trees.push('')
      continue
    }
    const partial = new Set<string>()
    for (const rel of excluded)
      for (let i = rel.indexOf('/'); i >= 0; i = rel.indexOf('/', i + 1)) partial.add(rel.slice(0, i))
    const trees = new Set<string>()
    for (const rel of selected) {
      if (!rel.includes('/')) {
        scope.top = true
        continue
      }
      let covered = false
      for (let i = rel.indexOf('/'); i >= 0; i = rel.indexOf('/', i + 1)) {
        const tree = rel.slice(0, i)
        if (!partial.has(tree)) {
          trees.add(tree)
          covered = true
          break
        }
      }
      if (!covered) scope.files.push(rel)
    }
    scope.trees = [...trees]
  }
  return result
}

export function storagePreference(directory: boolean, choice?: boolean) {
  const key = directory ? 'dfs-assets-folder-storage' : 'dfs-assets-file-storage'
  try {
    if (choice !== undefined) localStorage.setItem(key, choice ? 'external' : 'managed')
    const value = localStorage.getItem(key)
    if (value) return value === 'external'
  } catch {}
  return directory
}
