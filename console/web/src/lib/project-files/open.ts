import { baseNameOfPath, bothOf, fileKindOf, viewParamsQuery, windowId } from '@dfs/contracts'
import { FILE_KIND_ICON_NAMES } from '@dfs/ui/components/file-kind-icon'
import { CONSOLE_MCP_NAME, type LocatedFile, type PluginStatus, type PluginWindowStatus } from '../../../../shared/api'
import {
  FILE_WINDOW,
  FILE_WINDOW_KEY,
  FILES_DIR_PARAM,
  FILES_PATH_PARAM,
  FILES_WINDOW,
} from '../../../../shared/project-files'
import { projectFilesCopy } from '../../copy/lib/project-files/open'
import { fileOpenRequest } from '../file-links'
import { panelUrl, projectPath } from '../routes'
import { type OpenRequest, openViewRequest } from '../view-bridge'
import { markSeen } from './api'
import { noteSeenLocally } from './live'

export const FILES_WINDOW_NAME = bothOf(projectFilesCopy, 'filesWindow')
export const FILES_WINDOW_ICON = 'folder-tree'
export const FILE_WINDOW_NAME = bothOf(projectFilesCopy, 'fileWindow')
export const FILE_WINDOW_ICON = 'file-text'

export const FILES_WINDOW_STATUS: PluginWindowStatus = {
  id: FILES_WINDOW,
  name: FILES_WINDOW_NAME,
  icon: FILES_WINDOW_ICON,
  viewUrl: '',
  key: null,
  newTab: true,
  files: null,
}

export const FILE_WINDOW_STATUS: PluginWindowStatus = {
  id: FILE_WINDOW,
  name: FILE_WINDOW_NAME,
  icon: FILE_WINDOW_ICON,
  viewUrl: '',
  key: FILE_WINDOW_KEY,
  newTab: false,
  files: null,
}

const CONSOLE_WINDOW = (id: string) => id.slice(CONSOLE_MCP_NAME.length + 1)

export function filesOpenRequest(projectId: string, target: { dir?: string; path?: string } = {}): OpenRequest {
  const params: Record<string, string> = {}
  if (target.dir !== undefined) params[FILES_DIR_PARAM] = target.dir
  if (target.path !== undefined) params[FILES_PATH_PARAM] = target.path
  return {
    plugin: CONSOLE_MCP_NAME,
    window: CONSOLE_WINDOW(FILES_WINDOW),
    project: projectId,
    ...(Object.keys(params).length ? { params } : {}),
  }
}

export function projectFileOpenRequest(
  plugins: readonly Pick<PluginStatus, 'pluginId' | 'windows'>[] | null,
  projectId: string,
  located: LocatedFile | null,
): OpenRequest | null {
  if (!located || located.state === 'missing' || located.state === 'outside') return null
  if (located.state === 'dir') return filesOpenRequest(projectId, { dir: located.path })
  const kind = fileKindOf(located.path)
  if (kind === 'video' || kind === 'audio' || kind === 'image') {
    const media = fileOpenRequest(plugins, projectId, located)
    if (media) return { ...media, icon: FILE_KIND_ICON_NAMES[kind] }
    if (!plugins) return null
  }
  if (kind === 'text')
    return {
      plugin: CONSOLE_MCP_NAME,
      window: CONSOLE_WINDOW(FILE_WINDOW),
      project: projectId,
      key: located.path,
      title: baseNameOfPath(located.path),
      icon: FILE_KIND_ICON_NAMES.text,
    }
  return filesOpenRequest(projectId, { path: located.path })
}

export function openProjectFile(owner: string, projectId: string, request: OpenRequest, path: string | null) {
  const problem = openViewRequest(owner, request)
  if (problem === null && path) {
    void markSeen(projectId, [path])
    noteSeenLocally(projectId, [path])
  }
  return problem
}

export function projectFileHref(projectId: string, request: OpenRequest) {
  return panelUrl(projectPath(projectId), '', {
    tab: windowId(request.plugin, request.window ?? null),
    key: request.key ?? null,
    view: request.params ? viewParamsQuery(request.params) || null : null,
  })
}
