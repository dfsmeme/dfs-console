import { type AssetConflict, copyOf, isReferencePath, type PathTaken, referenceAssetPath } from '@dfs/contracts'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  addToProject,
  fetchProjectRefs,
  fetchProjectUses,
  libraryFeed,
  removeFromProject,
  useServerEvent,
} from '@/lib/api'
import { useHostVisible } from '@/lib/host'
import type { AssetItem, ProjectUses } from '../../../shared/api'
import { projectBarCopy } from '../copy/library/project-bar'
import {
  type AssetMark,
  addedTitle,
  assetMark,
  formAfter,
  type Pull,
  pathsByAsset,
  pullOf,
  removedNote,
} from './add-to-project'
import type { AddedResult } from './add-to-project-dialog'
import { useLibraryFollower } from './use-assets'

const REFRESH_MS = 250

export interface CurrentProject {
  id: string
  name: string | null
  dir: string | null
  gone: boolean
}

export interface ProjectAssets {
  busy: string | null
  taken: { assetId: string; question: PathTaken } | null
  kept: { assetId: string; note: string } | null
  unanswered: ProjectUses['unanswered']
  pathsOf: (id: string) => readonly string[] | null
  pullOf: (path: string) => Pull | null
  markOf: (id: string) => AssetMark | null
  add: (asset: AssetItem, conflict?: AssetConflict) => void
  added: (asset: AssetItem, result: AddedResult) => void
  remove: (assetId: string, path: string) => void
  cancelTaken: () => void
}

const NO_USES: ProjectUses = { ids: [], unanswered: [] }

export function useProjectAssets(project: CurrentProject | null, withUses: boolean): ProjectAssets | null {
  const projectId = project?.id ?? null
  const [paths, setPaths] = useState<ReadonlyMap<string, readonly string[]> | null>(null)
  const [uses, setUses] = useState<ProjectUses>(NO_USES)
  const [busy, setBusy] = useState<string | null>(null)
  const [taken, setTaken] = useState<ProjectAssets['taken']>(null)
  const [kept, setKept] = useState<ProjectAssets['kept']>(null)
  const [pulls, setPulls] = useState<ReadonlyMap<string, Pull>>(new Map())
  const visible = useHostVisible()
  const { follower, revision, refresh, reload } = useLibraryFollower(REFRESH_MS, () => true)
  useServerEvent('library', (event) => {
    if (withUses && libraryFeed.resumes(event)) reload()
  })

  useEffect(() => {
    void revision
    if (!projectId || !visible) return
    const controller = new AbortController()
    const request = follower.begin()
    const refs = fetchProjectRefs(projectId, controller.signal).then(({ refs, version }) => {
      setPaths(pathsByAsset(refs))
      return version
    })
    const answered = withUses
      ? fetchProjectUses(projectId, controller.signal).then((found) => {
          setUses(found)
          return !found.unanswered.length
        })
      : true
    Promise.all([refs, answered])
      .then(([version, complete]) => request.loaded(complete ? version : undefined))
      .catch(() => {
        if (!controller.signal.aborted) request.failed()
      })
    return () => {
      controller.abort()
      request.cancel()
    }
  }, [follower, projectId, withUses, revision, visible])

  const undo = useRef<string | null>(null)
  const closeUndo = () => {
    if (undo.current) toastManager.close(undo.current)
    undo.current = null
  }
  useServerEvent('pull', (event) => {
    if (event.projectId === projectId) setPulls((current) => new Map(current).set(event.path, pullOf(event)))
  })

  const used = useMemo(() => new Set(uses.ids), [uses])
  const markOf = useCallback((id: string) => assetMark(id, paths, used), [paths, used])
  if (!project || !projectId) return null

  const copy = copyOf(projectBarCopy)
  const failed = (title: string) => (error: Error) =>
    toastManager.add({ type: 'error', title, description: error.message })

  const remove = (assetId: string, path: string) => {
    setBusy(assetId)
    closeUndo()
    removeFromProject(assetId, projectId, path)
      .then((result) => {
        if (!result.ok) throw new Error(result.error)
        const note = removedNote(result.path, result.file)
        setKept(note ? { assetId, note } : null)
        toastManager.add({ type: 'success', title: copy.removed, ...(note ? { description: note } : {}) })
        refresh()
      })
      .catch(failed(copy.removeFailed))
      .finally(() => setBusy(null))
  }
  const added = (asset: AssetItem, result: AddedResult) => {
    setTaken(null)
    setKept(null)
    setPulls((current) => {
      const { path } = result
      if (result.pulled) return new Map(current).set(path, { state: 'pulled', method: result.method ?? null })
      return current.has(path) ? current : new Map(current).set(path, { state: 'pulling', method: null })
    })
    closeUndo()
    undo.current = toastManager.add({
      type: 'success',
      title: addedTitle(result.added, project.name),
      description: result.path,
      ...(result.added && isReferencePath(result.path)
        ? {
            actionProps: {
              children: copy.remove,
              onClick: () => remove(asset.id, result.path),
            },
          }
        : {}),
    })
    refresh()
  }
  const add = (asset: AssetItem, conflict?: AssetConflict) => {
    const path = taken?.assetId === asset.id && conflict ? taken.question.path : referenceAssetPath(asset)
    setBusy(asset.id)
    setKept(null)
    setPulls((current) => {
      const next = new Map(current)
      next.delete(path)
      return next
    })
    addToProject(asset.id, projectId, path, conflict)
      .then((result) => {
        if (result.ok) return added(asset, result)
        const form = formAfter(result)
        if (form.taken) setTaken({ assetId: asset.id, question: form.taken })
        else throw new Error(form.error ?? '')
      })
      .catch(failed(copy.addFailed))
      .finally(() => setBusy(null))
  }

  return {
    busy,
    taken,
    kept,
    unanswered: uses.unanswered,
    pathsOf: (id) => (paths ? (paths.get(id) ?? []) : null),
    pullOf: (path) => pulls.get(path) ?? null,
    markOf,
    add,
    added,
    remove,
    cancelTaken: () => setTaken(null),
  }
}
