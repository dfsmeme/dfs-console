import type { AssetList, SourceFolder } from '../../../shared/api'

export interface Crumb {
  name: string
  path: string
}

export function crumbsOf(folder: string): Crumb[] {
  const names = folder.split('/')
  return names.map((name, at) => ({ name, path: names.slice(0, at + 1).join('/') }))
}

export function parentFolder(folder: string) {
  const slash = folder.lastIndexOf('/')
  return slash < 0 ? null : folder.slice(0, slash)
}

export function diskPath({ root, path }: Pick<SourceFolder, 'root' | 'path'>) {
  const slash = path.indexOf('/')
  return slash < 0 ? root : `${root}${path.slice(slash)}`
}

export function childFolders(
  folders: readonly SourceFolder[],
  source: string | null | undefined,
  folder: string | null | undefined,
) {
  if (!source || !folder) return folders.filter(({ path }) => !path.includes('/'))
  return folders.filter((entry) => entry.source === source && parentFolder(entry.path) === folder)
}

export function folderCount(
  list: Pick<AssetList, 'folders'>,
  source: string | null | undefined,
  folder: string | null | undefined,
) {
  return list.folders?.find((entry) => entry.source === source && entry.path === folder)?.count ?? null
}

export function folderWithin(filePath: string, current: string | null | undefined) {
  const folder = parentFolder(filePath) ?? ''
  if (!current) return folder
  if (folder === current) return ''
  return folder.startsWith(`${current}/`) ? folder.slice(current.length + 1) : folder
}

export function stripShown<T>(folders: readonly T[], columns: number, open: boolean) {
  const room = Math.max(1, columns) * 2
  return open || folders.length <= room ? folders : folders.slice(0, room - 1)
}
