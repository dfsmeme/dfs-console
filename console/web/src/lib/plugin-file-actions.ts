import {
  copyOf,
  FILE_ACTION_PATHS_LIMIT,
  type FileAction,
  type FileActionAnswer,
  type FileActionCall,
  type FileActionJob,
  type FileActionState,
  fileExtension,
  localized,
} from '@dfs/contracts'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { createElement, useEffect, useMemo, useState } from 'react'
import type { PluginStatus } from '../../../shared/api'
import type { FileEntry } from '../../../shared/project-files'
import { pluginFileActionsCopy } from '../copy/lib/plugin-file-actions'
import { ApiError, api } from './api'
import { useGlobalPlugins } from './global-plugins'
import { useProjectEntry } from './project-plugins'

export const FILE_JOB_POLL_MS = 500
const DONE_MS = 5000
const PROBLEM_MS = 12_000
const SILENT_LIMIT = 20

export interface PluginFileAction {
  key: string
  pluginId: string
  icon: string | null
  action: FileAction
}

export function applicableFileActions(
  plugins: readonly PluginStatus[],
  entries: readonly FileEntry[],
): PluginFileAction[] {
  const extensions = new Set(
    entries.flatMap((entry) => (entry.kind === 'file' && !entry.outside ? (fileExtension(entry.path) ?? []) : [])),
  )
  return plugins.flatMap((plugin) =>
    (plugin.fileActions ?? []).flatMap((action) =>
      action.extensions.some((extension) => extensions.has(extension))
        ? [
            {
              key: `plugin:${plugin.pluginId}:${action.id}`,
              pluginId: plugin.pluginId,
              icon: action.icon ?? plugin.icon,
              action,
            },
          ]
        : [],
    ),
  )
}

function call(projectId: string, pluginId: string, body: FileActionCall) {
  return api<FileActionAnswer>(
    `/api/projects/${encodeURIComponent(projectId)}/file-actions/${encodeURIComponent(pluginId)}`,
    { method: 'POST', body },
  )
}

export function usePluginFileActions(projectId: string, entries: readonly FileEntry[], paths: readonly string[]) {
  const globals = useGlobalPlugins()
  const { plugins } = useProjectEntry(projectId)
  const actions = useMemo(
    () => applicableFileActions([...(plugins ?? []), ...(globals ?? [])], entries),
    [plugins, globals, entries],
  )
  const [states, setStates] = useState<ReadonlyMap<string, FileActionState>>(new Map())
  const asked = JSON.stringify([projectId, actions.map(({ key }) => key), paths])
  useEffect(() => {
    let current = true
    const [project, keys, targets] = JSON.parse(asked) as [string, string[], string[]]
    setStates(new Map())
    for (const key of keys) {
      if (targets.length > FILE_ACTION_PATHS_LIMIT) break
      const [, pluginId = '', id = ''] = key.split(':')
      void call(project, pluginId, { action: 'state', id, paths: targets }).then(
        ({ state }) => {
          if (current && state) setStates((known) => new Map(known).set(key, state))
        },
        () => {},
      )
    }
    return () => {
      current = false
    }
  }, [asked])
  return actions.map((target) => {
    const state = states.get(target.key)
    const tooMany = paths.length > FILE_ACTION_PATHS_LIMIT
    return {
      target,
      label: state?.label ?? localized(target.action.name),
      disabled: tooMany
        ? copyOf(pluginFileActionsCopy).tooMany(FILE_ACTION_PATHS_LIMIT)
        : state && !state.enabled
          ? (state.reason ?? '')
          : null,
      job: state?.job ?? null,
    }
  })
}

interface Follower {
  toast: string | null
}

const followers = new Map<string, Follower>()

function linesOf(lines: readonly string[]) {
  if (!lines.length) return undefined
  return createElement('span', { className: 'whitespace-pre-line wrap-anywhere' }, lines.join('\n'))
}

function problemToast(title: string, description: string) {
  toastManager.add({ type: 'error', title, description, timeout: PROBLEM_MS })
}

function shownJob(job: FileActionJob) {
  return {
    type: job.tone,
    title: job.title,
    description: linesOf(job.lines),
    timeout: job.tone === 'success' || !job.lines.length ? DONE_MS : PROBLEM_MS,
  }
}

async function follow(projectId: string, { pluginId, action }: PluginFileAction, first: FileActionJob) {
  const key = `${projectId}/${pluginId}/${first.id}`
  const follower: Follower = followers.get(key) ?? { toast: null }
  const already = followers.has(key)
  followers.set(key, follower)
  const stop = () =>
    void call(projectId, pluginId, { action: 'stop', id: action.id, job: first.id }).catch((error: Error) =>
      problemToast(localized(action.name), error.message),
    )
  const running = (job: FileActionJob) => ({
    type: 'loading',
    title: job.title,
    description: linesOf(job.lines),
    timeout: 0,
    actionProps: { children: copyOf(pluginFileActionsCopy).stop, onClick: stop },
  })
  follower.toast ??= toastManager.add({
    ...running(first),
    onClose: () => {
      follower.toast = null
    },
  })
  if (already) return
  let job: FileActionJob | null = first
  let silent = 0
  while (job && !job.ended) {
    await new Promise((resolve) => setTimeout(resolve, FILE_JOB_POLL_MS))
    try {
      const answer = await call(projectId, pluginId, { action: 'progress', id: action.id, job: first.id })
      if (answer.error && ++silent < SILENT_LIMIT) continue
      silent = 0
      job = answer.job
    } catch (error) {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) job = null
      continue
    }
    if (job && !job.ended && follower.toast) toastManager.update(follower.toast, running(job))
  }
  followers.delete(key)
  if (follower.toast) toastManager.close(follower.toast)
  if (job) toastManager.add(shownJob(job))
  else problemToast(localized(action.name), copyOf(pluginFileActionsCopy).lost)
}

export async function runFileAction(
  projectId: string,
  target: PluginFileAction,
  paths: readonly string[],
  jobId: string | null,
) {
  const { pluginId, action } = target
  const { id } = action
  try {
    const answer = await call(
      projectId,
      pluginId,
      jobId ? { action: 'progress', id, job: jobId } : { action: 'run', id, paths: [...paths] },
    )
    if (answer.job?.ended) toastManager.add(shownJob(answer.job))
    else if (answer.job) await follow(projectId, target, answer.job)
    else problemToast(localized(action.name), answer.error ?? copyOf(pluginFileActionsCopy).lost)
  } catch (error) {
    problemToast(localized(action.name), (error as Error).message)
  }
}
