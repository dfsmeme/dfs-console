import { copyOf } from '@dfs/contracts'
import { UPLOAD_LEASE_MS } from '@dfs/contracts/uploads'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { reviewId } from '@dfs/ui/lib/review-entry'
import { UploadBatchNotCreated } from '@dfs/ui/lib/upload-center'
import { canPickHandles } from '@dfs/ui/lib/upload-handles'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { desktopPathOf, type FilePlan, planFiles, type Received, routeFiles } from '@/lib/file-drop'
import { pathsText } from '@/lib/file-paths'
import { useGlobalPlugins } from '@/lib/global-plugins'
import { HANDOFF_LIMIT_MESSAGE, type HandoffDraft } from '@/lib/handoff'
import { projectListSnapshot, projectSendGrant, type SendGrant, useCachedProjectList } from '@/lib/projects'
import { isForeground, useForeground } from '@/lib/thread-seen'
import { currentThreads, useThreads } from '@/lib/threads'
import type { AttachmentAccess } from '@/lib/uploads/attachment-access'
import { deliveredHeldItem, type UploadDraft, uploadDrafts, uploadToCancel } from '@/lib/uploads/card-state'
import {
  centerFor,
  draftSnapshot,
  isRemoteProject,
  markDelivered,
  newThreadKey,
  remoteCenterOf,
  threadSnapshot,
  threadUploads,
  wasDelivered,
} from '@/lib/uploads/center'
import { newChoiceId } from '@/lib/uploads/choice-store'
import {
  delegatedCard,
  ensureLibrary,
  ensureLibraryRunning,
  fallbackCard,
  libraryCard,
  libraryStatus,
  remoteLibraryCard,
} from '@/lib/uploads/library'
import { pendingFilesForDraft } from '@/lib/uploads/pending-files'
import { threadSelection } from '@/lib/uploads/thread-selection'
import type { Reviews } from '@/lib/use-reviews'
import { HANDOFF_CARD_LIMIT } from '../../../../shared/api'
import { fileReceiverCopy } from '../../copy/components/chat/file-receiver'

export type { UploadDraft }

export type FileTarget = (received: Received) => void

function errorText(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/^Error invoking remote method '[^']*': (?:Error: )?/, '')
}

type ShowNotice = (text: string, tone: 'info' | 'warning') => boolean

export function useFileReceiver({
  visible,
  onNotice,
  reviews,
  projectId,
  thread,
  generation,
  uploadOnly = false,
  access,
  sendGrant,
  cardsRef,
  addCard,
  insertText,
}: {
  visible?: boolean
  onNotice?: ShowNotice
  reviews?: Pick<Reviews, 'scope' | 'uploads'>
  uploadOnly?: boolean
  access?: AttachmentAccess
  sendGrant?: SendGrant | null
  generation: string | null
  projectId: string | null
  thread: { id: string; title: string } | null
  cardsRef: { readonly current: HandoffDraft[] }
  addCard: (card: HandoffDraft, id: string) => Promise<boolean>
  insertText: (text: string) => void
}) {
  const warn = useCallback(
    (title: string, description?: string) => {
      if (onNotice?.(description ? `${title} · ${description}` : title, 'warning')) return
      toastManager.add({ title, ...(description ? { description } : {}), type: 'warning' })
    },
    [onNotice],
  )
  const plugins = useGlobalPlugins()
  const projects = useCachedProjectList()
  const { threads } = useThreads()
  const listed = projects?.projects.find((project) => project.id === projectId)
  const projectDir = listed?.dir ?? null
  const grantGeneration = listed?.remote?.generation
  const worktreeDir = threads?.find((candidate) => candidate.id === thread?.id)?.worktree?.dir ?? null
  const remote = isRemoteProject(projectId)
  const center = centerFor(projectId)
  const source = useSyncExternalStore(center.subscribe, center.snapshot)
  const selectSnapshot = access ? draftSnapshot : threadSnapshot
  const snapshot = useMemo(
    () => selectSnapshot(source, projectId, grantGeneration),
    [source, projectId, grantGeneration, selectSnapshot],
  )
  const draftKey = newThreadKey(projectId, generation)
  const threadKey = access?.threadKey ?? thread?.id ?? draftKey
  const threadKeys = useMemo(
    () => (generation !== null && threadKey !== draftKey ? [threadKey, draftKey] : [threadKey]),
    [threadKey, draftKey, generation],
  )
  const localDraft = remote ? undefined : reviews?.scope.key
  const ordinary = useMemo(() => pendingFilesForDraft(localDraft), [localDraft])
  const files = access?.files ?? ordinary
  const pending = useSyncExternalStore(files.subscribe, files.snapshot)
  const owner = access ?? sendGrant
  const delivering = useRef(new Map<string, typeof owner>())
  const [outcomes, setOutcomes] = useState(new Map<string, { owner: typeof owner; state: 'failed' | 'finished' }>())
  const warned = useRef(new Set<string>())
  const projectDirs = [projectDir, worktreeDir].filter((dir): dir is string => Boolean(dir))
  const dirsKnown = projectId === null || projectDir !== null
  const context = { files, projectId, thread, plugins, insertText, projectDirs, dirsKnown, remote, access }
  const shown = useRef<symbol | null>(null)
  useLayoutEffect(() => {
    shown.current = visible ? Symbol(localDraft ?? threadKey) : null
    return () => {
      shown.current = null
    }
  }, [visible, threadKey, localDraft])
  const latest = useRef(context)
  latest.current = context

  const state = useCallback(
    (id: string, batchId: string | null) => {
      if (wasDelivered(id)) return 'finished'
      const outcome = outcomes.get(`${batchId}:${id}`)
      return outcome && outcome.owner === owner ? outcome.state : 'pending'
    },
    [outcomes, owner],
  )
  const included = useSyncExternalStore(threadSelection.subscribe, threadSelection.snapshot)
  const scoped = useMemo(() => threadUploads(snapshot, threadKeys), [snapshot, threadKeys])
  const choices = useMemo(() => {
    if (access) return null
    if (!localDraft || !pending.length) return scoped.choices
    const merged = new Map(scoped.choices)
    for (const { batchId, key, selectionId } of pending) {
      const item = `${batchId}:${key}`
      if (selectionId && !merged.has(item)) merged.set(item, selectionId)
    }
    return merged
  }, [access, localDraft, pending, scoped.choices])
  useEffect(() => {
    if (localDraft && pending.length) files.confirm(scoped.choices)
  }, [localDraft, files, pending, scoped.choices])
  const selected = useCallback(
    (batchId: string | null, id: string) =>
      access
        ? files.owns(access.threadKey, batchId, id)
        : included(projectId, threadKeys, batchId, id, choices?.get(`${batchId}:${id}`)),
    [access, files, projectId, threadKeys, included, choices],
  )
  const threadId = thread?.id ?? null
  const foreground = useForeground()
  const canRestore = remote && !access && !listed?.problem && listed?.remote?.scopes.includes('edit')
  const known = new Set(choices?.values())
  for (const file of pending) known.add(file.key)
  const missing = canRestore
    ? (reviews?.uploads.filter(
        ({ selectionId }) =>
          !known.has(selectionId) && threadSelection.selectionStatus(projectId, selectionId) === 'selected',
      ) ?? [])
    : []
  const lookup = missing.map(({ selectionId }) => selectionId).join(' ')
  const scope = reviews?.scope
  const check = useMemo(() => ({ scope, lookup }), [scope, lookup])
  const [checked, setChecked] = useState<{ check: typeof check; failed: boolean }>()
  const result = checked?.check === check ? checked : null
  const complete = result?.failed === false
  const allowed = useCallback(() => {
    if (!remote || access) return true
    if (
      !sendGrant ||
      sendGrant === 'local' ||
      sendGrant.generation !== grantGeneration ||
      projectSendGrant(projectId, threadId) !== sendGrant
    )
      return false
    const project = projectListSnapshot()?.projects.find(({ id }) => id === projectId)
    if (project?.problem || !project?.remote?.scopes.includes('edit')) return false
    if (!threadId) return true
    const thread = currentThreads()?.find(({ id }) => id === threadId)
    return thread?.projectId === projectId && thread.historyThrough === undefined
  }, [remote, access, sendGrant, grantGeneration, projectId, threadId])
  useEffect(() => {
    if (complete || !visible || !foreground || !check.lookup || !check.scope || !sendGrant || sendGrant === 'local')
      return
    let live = true
    const current = () => live && isForeground() && allowed() && !!check.scope?.active()
    const finish = (failed: boolean) => {
      if (current()) setChecked({ check, failed })
    }
    void center.restoreSelections(sendGrant.generation, threadKeys, check.lookup.split(' '), current).then(
      () => finish(false),
      () => finish(true),
    )
    return () => {
      live = false
    }
  }, [center, check, complete, allowed, sendGrant, threadKeys, visible, foreground])

  const uploads = files.drafts(access?.threadKey ?? '', uploadDrafts(scoped, state, selected), selected)
  if (!complete)
    for (const { selectionId, name, size } of missing)
      uploads.push({
        key: selectionId,
        name,
        size,
        sent: 0,
        status: 'waiting',
        error: null,
        batchId: null,
        resumable: false,
        attachment: result ? 'failed' : 'waiting',
      })
  const uploadsRef = useRef(uploads)
  uploadsRef.current = uploads

  useEffect(() => {
    if (!remote || grantGeneration === undefined) return
    for (const { id, target } of source.held)
      if (
        target.kind === 'thread' &&
        target.projectId === projectId &&
        (!('grantGeneration' in target) || target.grantGeneration !== grantGeneration)
      )
        void center.cancel({ batch: id })
  }, [center, source.held, projectId, remote, grantGeneration])

  const savedCards = cardsRef.current
  useEffect(() => {
    if (!remote || access || !sendGrant || sendGrant === 'local' || !snapshot.held.length) return
    for (const card of savedCards) {
      if (!card.upload || card.grantGeneration !== sendGrant.generation) continue
      const held = deliveredHeldItem(threadSnapshot(center.snapshot(), projectId, sendGrant.generation), card.upload)
      if (held) void center.cancel(held)
    }
  }, [savedCards, center, projectId, remote, access, sendGrant, snapshot])

  const batchIds = [...scoped.batches].join(' ')
  const { listedTarget } = scoped
  useEffect(() => {
    if (!access && listedTarget && threadSelection.unsaved(projectId)) void threadSelection.sync()
  }, [access, projectId, listedTarget])
  useEffect(() => {
    if (!access && batchIds) void threadSelection.sync()
  }, [access, batchIds])
  useEffect(() => {
    for (const id of batchIds.split(' ')) {
      if (id && !id.startsWith('held-') && !center.snapshot().items[id]) void center.loadItems(id)
    }
  }, [batchIds, center])

  const elsewhere = uploads
    .filter((upload) => upload.status === 'sending' && upload.batchId && !snapshot.local[upload.key])
    .map((upload) => `${upload.batchId}:${upload.sent}`)
    .join(' ')
  useEffect(() => {
    if (!elsewhere) return
    const timer = setTimeout(() => {
      for (const entry of new Set(elsewhere.split(' ').map((part) => part.split(':')[0] as string)))
        void center.loadItems(entry)
    }, UPLOAD_LEASE_MS + 1000)
    return () => clearTimeout(timer)
  }, [elsewhere, center])

  useEffect(() => {
    if (!allowed() || (access && (!access.allowed() || !pending.length))) return
    for (const item of scoped.items) {
      if (!selected(item.batchId, item.id)) continue
      const key = `${item.batchId}:${item.id}`
      if (item.state === 'failed' && item.error && !warned.current.has(key)) {
        warned.current.add(key)
        warn(copyOf(fileReceiverCopy).uploadFailed(item.name), item.error)
      }
      if (item.state !== 'done' || !item.assetId || !item.batchId) continue
      const id = item.id
      if (
        state(id, item.batchId) !== 'pending' ||
        (delivering.current.has(key) && delivering.current.get(key) === owner)
      )
        continue
      const assetId = item.assetId
      const upload = { batchId: item.batchId, id, selectionId: choices?.get(key) }
      const settle = (state: 'failed' | 'finished') => {
        if (delivering.current.get(key) === owner && allowed())
          setOutcomes((all) => new Map(all).set(key, { owner, state }))
      }
      const ready = () => {
        if (!allowed() || !selected(item.batchId, id) || wasDelivered(id)) return false
        if (!access && threadSelection.status(projectId, upload) === 'unknown') {
          warn(copyOf(fileReceiverCopy).selectionUnavailable)
          settle('failed')
          return false
        }
        return true
      }
      delivering.current.set(key, owner)
      void (async () => {
        try {
          if (!access) {
            await threadSelection.sync()
            if (!ready()) return
          }
          const card = remote
            ? await remoteLibraryCard(
                projectId,
                assetId,
                item.name,
                remoteCenterOf(projectId).machine() || listed?.remote?.machine || '',
                access ? undefined : grantGeneration,
              )
            : ((await libraryCard(assetId, projectId).catch(() => null)) ?? fallbackCard(assetId, item.name))
          if (access) {
            await access.waitForCheck()
            if (!access.allowed()) return
          } else await threadSelection.sync()
          if (!ready()) return
          const current = threadUploads(selectSnapshot(center.snapshot(), projectId, grantGeneration), threadKeys)
          if (remote && !access && upload.selectionId !== current.choices.get(key)) return
          if (
            !current.items.some(
              (entry) =>
                entry.id === id &&
                entry.batchId === item.batchId &&
                entry.state === 'done' &&
                entry.assetId === assetId,
            )
          )
            return
          if (!card) return settle('failed')
          const added = await addCard(
            {
              key: `upload-${id}`,
              ...card,
              images: [],
              pick: null,
              draft: '',
              ...(access ? delegatedCard(card.title, assetId, projectId) : { upload }),
            },
            id,
          )
          if (added) {
            markDelivered(id)
            if (access) files.remove(access.threadKey, item.batchId, id)
            const { duplicate } = copyOf(fileReceiverCopy)
            if (item.duplicate && !onNotice?.(duplicate, 'info'))
              toastManager.add({ title: duplicate, description: item.name, type: 'info' })
          } else if (ready()) warn(HANDOFF_LIMIT_MESSAGE())
          settle(added ? 'finished' : 'failed')
        } catch (error) {
          settle('failed')
          if (!access && allowed()) warn((error as Error).message)
        } finally {
          if (delivering.current.get(key) === owner) delivering.current.delete(key)
        }
      })()
    }
  }, [
    scoped,
    selectSnapshot,
    choices,
    threadKeys,
    addCard,
    access,
    owner,
    state,
    files,
    pending,
    center,
    grantGeneration,
    listed?.remote?.machine,
    selected,
    projectId,
    allowed,
    remote,
    warn,
    onNotice,
  ])

  const receive = useCallback<FileTarget>(
    (received) => {
      const view = shown.current
      const { access: permit, files } = latest.current
      if (permit && !permit.allowed()) return
      const { plugins: known, projectDirs: dirs, dirsKnown, insertText: insert, remote: elsewhere } = latest.current
      const copy = copyOf(fileReceiverCopy)
      const found = planFiles(
        received,
        elsewhere || uploadOnly ? null : desktopPathOf(),
        elsewhere || uploadOnly ? [] : dirs,
      )
      const plan =
        dirsKnown || elsewhere
          ? found
          : { ...found, paths: [...found.paths, ...found.media.map((entry) => entry.path)], media: [] }
      const library = elsewhere || known === null || libraryStatus(known) !== null
      const candidates = library ? [...plan.uploads, ...plan.media.map((entry) => entry.file)] : plan.uploads
      const previous = uploadsRef.current
      const replaced = previous.filter(
        (upload) =>
          !permit &&
          (upload.status === 'stopped' || upload.status === 'expired') &&
          !upload.resumable &&
          upload.batchId !== null &&
          candidates.some((file) => file.name === upload.name && file.size === upload.size),
      )
      const room = HANDOFF_CARD_LIMIT - cardsRef.current.length - uploadsRef.current.length + replaced.length
      const {
        insert: paths,
        noLibrary,
        cardsFull,
        taken: picked,
        takenMedia,
        dropped,
      } = routeFiles(plan, library, room)
      const names = (media: FilePlan['media']) => media.map((entry) => entry.file.name).join(', ')
      if (paths.length) insert(pathsText(paths))
      if (noLibrary.length) warn(copy.notInLibrary(names(noLibrary)), copy.noLibrary)
      if (cardsFull.length) warn(copy.notInLibrary(names(cardsFull)), copy.cardsFull)
      if (plan.folders) warn(copy.folders)
      if (dropped) warn(picked.length ? copy.tooMany : HANDOFF_LIMIT_MESSAGE())
      if (!picked.length) return
      const { projectId: project, thread: current } = latest.current
      const waiting = picked.map(
        (file): UploadDraft => ({
          key: permit ? reviewId() : newChoiceId(project),
          name: file.name,
          size: file.size,
          sent: 0,
          status: 'waiting',
          error: null,
          batchId: null,
          resumable: false,
        }),
      )
      const keys = new Set(waiting.map((draft) => draft.key))
      files.add(permit?.threadKey ?? '', waiting)
      const target = centerFor(project)
      let finishRegistration: ((batchId?: string) => void) | undefined
      let failed = false
      let submittedKeys: string[] = []
      void (async () => {
        let libraryReady = false
        try {
          const plugins = latest.current.plugins
          if (!isRemoteProject(project))
            await (plugins ? ensureLibrary(libraryStatus(plugins)) : ensureLibraryRunning())
          libraryReady = true
          const handles = await Promise.all(
            picked.map((file, index) => files.handle(waiting[index].key, received.handles?.get(file))),
          )
          if (permit) {
            await permit.waitForCheck()
            if (!permit.allowed()) {
              failed = true
              return
            }
          }
          let drafts = waiting.flatMap((draft, index) =>
            files.has(draft.key) ? [{ key: draft.key, file: picked[index], handle: handles[index] }] : [],
          )
          if (!drafts.length) return
          if (!permit) {
            const ids = drafts.map((draft) => draft.key)
            if (!(await threadSelection.reserve(project, ids))) {
              failed = !!localDraft
              return
            }
            if (isRemoteProject(project) && grantGeneration && scope)
              await scope.rememberUploads(
                drafts.map(({ key, file }) => ({
                  selectionId: key,
                  grantGeneration,
                  name: file.name,
                  size: file.size,
                })),
              )
            drafts = drafts.filter((draft) => files.has(draft.key))
            if (!drafts.length) return
          }
          const taken = drafts.map((draft) => draft.file)
          const roots = drafts.map((draft) => draft.handle)
          if (!permit)
            finishRegistration = threadSelection.registering(
              project,
              threadKey,
              threadUploads(target.snapshot(), threadKeys).batches,
            )
          submittedKeys = drafts.map((draft) => draft.key)
          const result = await target.submit(
            taken.map((file, index) => ({
              file,
              folderPath: null,
              root: canPickHandles() ? (roots[index] ?? undefined) : undefined,
            })),
            {
              kind: 'thread',
              projectId: project,
              threadKey,
              title: current?.title ?? null,
              ...(!permit && { selectionIds: submittedKeys }),
              ...(isRemoteProject(project) ? { grantGeneration } : {}),
            },
          )
          const removed = files.submitted(submittedKeys, result)
          const mapped = permit ? null : threadUploads(target.snapshot(), threadKeys).choices
          if (choices && mapped)
            for (const row of previous) {
              if (!row.batchId || row.batchId === result.batchId) continue
              const before = choices.get(`${row.batchId}:${row.key}`)
              const after = mapped.get(`${result.batchId}:${row.key}`)
              if (before && after && before !== after && submittedKeys.includes(after))
                threadSelection.release(project, before)
            }
          for (const itemId of removed) {
            if (!permit)
              threadSelection.remove(project, result.batchId, itemId, mapped?.get(`${result.batchId}:${itemId}`))
            void target.cancel({ batchId: result.batchId, itemId })
          }
          finishRegistration?.(result.batchId)
          finishRegistration = undefined
          if (permit || localDraft) failed = !result.batchId || submittedKeys.some((_, index) => !result.itemIds[index])
          if (permit) {
            target.onHeldResult(result.batchId, (settled) => {
              for (const itemId of files.submitted(result.itemIds, settled))
                void target.cancel({ batchId: settled.batchId, itemId })
            })
          }
          for (const upload of replaced)
            if (
              upload.batchId &&
              !result.itemIds.includes(upload.key) &&
              threadSelection.remove(
                project,
                upload.batchId,
                upload.key,
                choices?.get(`${upload.batchId}:${upload.key}`),
              )
            )
              void target.cancel({ batchId: upload.batchId, itemId: upload.key })
        } catch (error) {
          if (permit) {
            failed = true
            return
          }
          if (error instanceof UploadBatchNotCreated) submittedKeys = []
          failed = !!localDraft
          const reason = errorText(error)
          const remaining = new Map(
            picked.map((file, index) => [file, waiting[index].key] as const).filter(([, key]) => files.has(key)),
          )
          const media = takenMedia.filter((entry) => remaining.has(entry.file))
          const others = [...remaining.keys()].filter((file) => !media.some((entry) => entry.file === file))
          if (media.length && !libraryReady && view && shown.current === view && scope?.active() !== false) {
            insert(pathsText(media.map((entry) => entry.path)))
            for (const [file, key] of remaining) if (!others.includes(file)) files.remove('', null, key)
            warn(copy.notInLibrary(names(media)), reason)
          } else if (media.length) warn(copy.uploadFailed(names(media)), reason)
          if (others.length) warn(copy.uploadFailed(others.map((file) => file.name).join(', ')), reason)
        } finally {
          finishRegistration?.()
          if (!permit) for (const key of keys) if (!submittedKeys.includes(key)) threadSelection.release(project, key)
          files.finish(keys, failed)
        }
      })()
    },
    [cardsRef, threadKey, threadKeys, grantGeneration, uploadOnly, choices, scope, localDraft, warn],
  )

  const cancel = (key: string) => {
    const upload = uploads.find((file) => file.key === key)
    if (!upload) return
    const { batchId } = upload
    if (!batchId && missing.some((item) => item.selectionId === key)) {
      threadSelection.release(projectId, key)
      return
    }
    const selectionId = choices?.get(`${batchId}:${key}`)
    const removed =
      access || !batchId
        ? files.remove(access?.threadKey ?? '', batchId, key)
        : threadSelection.remove(projectId, batchId, key, selectionId)
    if (!removed) return
    if (!access && !batchId) threadSelection.remove(projectId, null, key)
    const ref = uploadToCancel(center.snapshot(), upload, selectionId)
    if (!ref) return
    void center.cancel(ref).then(() => {
      if (!access && localDraft && center.snapshot().local[key]?.batchId !== ref.batchId)
        files.remove('', ref.batchId, key)
    })
  }

  const resume = useCallback((key: string) => void center.resume({ item: key }), [center])
  const retry = useCallback((key: string) => void center.retry({ item: key }), [center])

  return {
    uploads,
    receive,
    cancel,
    resume,
    retry,
    center,
    machine: remote ? remoteCenterOf(projectId).machine() : null,
    willUpload: remote || desktopPathOf() === null,
  }
}
