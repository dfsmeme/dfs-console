import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type {
  AddProjectResponse,
  BrowseResponse,
  CreateProjectBody,
  CreateProjectResponse,
  DeleteProjectBody,
  DeleteProjectResponse,
  NewProjectInfo,
  ProjectDeletePreviewResponse,
  ProjectList,
  RetryCreationBody,
} from '../../../shared/api'
import { api } from './api'
import { useConsoleEvents } from './events'

const REFRESH_MS = 10_000

let cachedList: ProjectList | null = null
let listError: string | null = null
const listListeners = new Set<() => void>()

function notifyList() {
  for (const listener of listListeners) listener()
}

function subscribeList(listener: () => void) {
  listListeners.add(listener)
  return () => {
    listListeners.delete(listener)
  }
}

const deletedProjects = new Set<string>()

function withoutDeleted(list: ProjectList): ProjectList {
  if (!list.projects.some((project) => deletedProjects.has(project.id))) return list
  return { ...list, projects: list.projects.filter((project) => !deletedProjects.has(project.id)) }
}

export function dropDeletedProject(projectId: string) {
  deletedProjects.add(projectId)
  if (cachedList) cachedList = withoutDeleted(cachedList)
  notifyList()
}

let seenWrites: Promise<unknown> = Promise.resolve()
let listRequests = 0
let appliedListRequest = 0

export function recordProjectSeen(projectId: string) {
  if (deletedProjects.has(projectId)) return Promise.resolve()
  const write = api<{ ok: true }>(`/api/projects/${encodeURIComponent(projectId)}/seen`, { method: 'POST' }).catch(
    () => {},
  )
  seenWrites = Promise.all([seenWrites, write])
  return write
}

export function refreshProjectList() {
  const request = ++listRequests
  return seenWrites
    .then(() => api<ProjectList>('/api/projects'))
    .then(
      (next) => {
        if (request < appliedListRequest) return next
        appliedListRequest = request
        cachedList = withoutDeleted(next)
        listError = null
        notifyList()
        return cachedList
      },
      (error: Error) => {
        if (request >= appliedListRequest) {
          appliedListRequest = request
          listError = error.message
          notifyList()
        }
        throw error
      },
    )
}

export function projectListSnapshot() {
  return cachedList
}

export function useCachedProjectList() {
  return useSyncExternalStore(subscribeList, projectListSnapshot)
}

export function useProjectListError() {
  return useSyncExternalStore(subscribeList, () => listError)
}

export type ProjectPresence = 'listed' | 'missing' | 'checking'

export function projectPresence(
  list: ProjectList | null,
  projectId: string,
  checkedFor: string | null,
): ProjectPresence {
  if (list?.projects.some((project) => project.id === projectId)) return 'listed'
  return checkedFor === projectId ? 'missing' : 'checking'
}

export function useProjectPresence(projectId: string | null): ProjectPresence | null {
  const list = useCachedProjectList()
  const [checkedFor, setCheckedFor] = useState<string | null>(null)
  const presence = projectId === null ? null : projectPresence(list, projectId, checkedFor)
  const unlisted = presence !== null && presence !== 'listed'
  useEffect(() => {
    if (!projectId || !unlisted) return
    let current = true
    refreshProjectList()
      .then(() => {
        if (current) setCheckedFor(projectId)
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [projectId, unlisted])
  return presence
}

export function useProjectList() {
  const list = useCachedProjectList()
  const error = useProjectListError()
  const refresh = useCallback(() => {
    refreshProjectList().catch(() => {})
  }, [])
  useEffect(() => {
    refresh()
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    const timer = setInterval(onVisible, REFRESH_MS)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])
  useConsoleEvents(() => {}, refresh)
  return { list, error, refresh }
}

export type AddProjectView = 'root' | 'browse' | 'new'

export interface AddProjectDialogState {
  open: boolean
  view: AddProjectView
}

let dialogState: AddProjectDialogState = { open: false, view: 'root' }
const dialogListeners = new Set<() => void>()

export function setAddProjectDialog(next: Partial<AddProjectDialogState>) {
  dialogState = { ...dialogState, ...next }
  for (const listener of dialogListeners) listener()
}

export function openAddProject(view: AddProjectView) {
  setAddProjectDialog({ open: true, view })
}

function subscribeDialog(listener: () => void) {
  dialogListeners.add(listener)
  return () => {
    dialogListeners.delete(listener)
  }
}

export function useAddProjectDialog() {
  return useSyncExternalStore(subscribeDialog, () => dialogState)
}

export function addProject(path: string) {
  return api<AddProjectResponse>('/api/projects', { method: 'POST', body: { path } })
}

export function removeProject(id: string) {
  return api<{ ok: true }>(`/api/projects/${encodeURIComponent(id)}/remove`, { method: 'POST' })
}

export function projectDeletePreview(id: string) {
  return api<ProjectDeletePreviewResponse>(`/api/projects/${encodeURIComponent(id)}/delete`)
}

export function deleteProject(id: string, confirm: string) {
  return api<DeleteProjectResponse>(`/api/projects/${encodeURIComponent(id)}/delete`, {
    method: 'POST',
    body: { confirm } satisfies DeleteProjectBody,
  })
}

export function retryDeleteProject(id: string) {
  return api<DeleteProjectResponse>(`/api/projects/${encodeURIComponent(id)}/delete/retry`, { method: 'POST' })
}

export function browse(path: string) {
  return api<BrowseResponse>(`/api/browse?path=${encodeURIComponent(path)}`)
}

export function newProjectInfo() {
  return api<NewProjectInfo>('/api/projects/new')
}

export function createProject(body: CreateProjectBody) {
  return api<CreateProjectResponse>('/api/projects/new', { method: 'POST', body })
}

export function retryCreation(body: RetryCreationBody) {
  return api<CreateProjectResponse>('/api/projects/new/retry', { method: 'POST', body })
}
