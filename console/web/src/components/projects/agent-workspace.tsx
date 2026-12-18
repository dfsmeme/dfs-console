import { ErrorText } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@dfs/ui/components/ui/select'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { randomUuid } from '@dfs/ui/lib/random-uuid'
import { ArrowUp, MonitorSmartphone, Paperclip, RefreshCw, X } from 'lucide-react'
import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { type AgentDraft, draftThreadKey, newAgentDraft } from '@/lib/agent-draft'
import { ApiError, api } from '@/lib/api'
import { splitTransfer } from '@/lib/file-drop'
import type { HandoffDraft } from '@/lib/handoff'
import { useCopy, useLanguage } from '@/lib/language'
import { agentWorkspaceKey, readPref, writePref } from '@/lib/layout-prefs'
import { useRemote } from '@/lib/remote'
import { remoteProjectLabel } from '@/lib/remote-project-label'
import { navigate } from '@/lib/router'
import { draftPath } from '@/lib/routes'
import { AttachmentAccess } from '@/lib/uploads/attachment-access'
import { isRemoteProject } from '@/lib/uploads/center'
import type { AgentChoice, AgentSelection, ProjectSummary, RemoteView } from '../../../../shared/api'
import { agentChoiceCopy } from '../../copy/components/projects/agent-choice'
import { remoteProjectsCopy } from '../../copy/components/projects/remote-projects'
import { useFileReceiver } from '../chat/use-file-receiver'
import {
  alignInspection,
  authorizedStamp,
  currentInspection,
  type Inspection,
  localAgentGrant,
  projectGrant,
} from './agent-access'

const local = 'local'
const fresh = 'new'
type Choice = { value: string; label: string }
const agentKey = (peerId: string, grant: string) => JSON.stringify([peerId, grant])
function Picker({
  label,
  items,
  value,
  change,
  placeholder,
  wrap = false,
}: {
  label: string
  items: Choice[]
  value: string
  change: (value: string) => void
  placeholder?: string
  wrap?: boolean
}) {
  return (
    <div className="min-w-0 space-y-1">
      <div className="text-muted-foreground text-xs">{label}</div>
      <Select
        items={items}
        value={items.some((item) => item.value === value) ? value : null}
        onValueChange={(next, details) => {
          if (details.reason !== 'item-press' || !next || !items.some((item) => item.value === next)) {
            details.cancel()
            return
          }
          change(next)
        }}
      >
        <SelectTrigger aria-label={label} className="min-w-0">
          <SelectValue
            className={wrap ? 'wrap-anywhere whitespace-normal py-1' : undefined}
            placeholder={placeholder}
          />
        </SelectTrigger>
        <SelectPopup alignItemWithTrigger={false} className="w-(--anchor-width)">
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </div>
  )
}

function restore(key: string): AgentSelection {
  try {
    const value = JSON.parse(readPref(key) ?? 'null')
    if (
      typeof value?.agent === 'string' &&
      typeof value.project === 'string' &&
      typeof value.grant === 'string' &&
      (!value.session || typeof value.session === 'string')
    )
      return value
  } catch {}
  return { project: '', agent: local, grant: '' }
}

export function AgentWorkspace({ projects }: { projects: ProjectSummary[] }) {
  const { view, error } = useRemote()
  if (!view?.grantor || !view.agents || !view.grantors.some((peer) => peer.confirmed)) return null
  return <Workspace key={view.identity.fingerprint} projects={projects} view={view} synced={!error} />
}

function agentProblem(view: RemoteView, choice: AgentSelection) {
  if (choice.agent === local) return null
  const peer = view.grantors.find((item) => item.id === choice.agent)
  if (!peer?.confirmed) return 'agentUnknown'
  if (!peer.online) return 'agentOffline'
  if (view.agentSyncPending?.includes(peer.id)) return 'agentPending'
  const offer = view.agents?.find((item) => item.peerId === peer.id)
  if (!offer) return view.agentSyncPending ? 'agentDenied' : 'agentUnknown'
  return offer.grant === choice.grant ? null : 'agentChanged'
}

function useInspection(choice: AgentSelection, grant: Inspection['grant']) {
  const [request, setRequest] = useState<Inspection>({ choice, grant })
  const aligned = alignInspection(request, choice, grant)
  if (aligned !== request) setRequest(aligned)
  const refresh = () => setRequest({ choice, grant })
  useEffect(() => {
    const expires = request.grant?.expiresAt
    if (!expires) return
    let timer: ReturnType<typeof setTimeout>
    function check(deadline: number) {
      const remaining = deadline - Date.now()
      if (remaining <= 0)
        setRequest((current) => (current === request ? { choice, grant: null, stale: true } : current))
      else timer = setTimeout(() => check(deadline), Math.min(remaining, 2_147_483_647))
    }
    check(expires)
    return () => clearTimeout(timer)
  }, [request, choice])
  return { request, refresh }
}

function Workspace({ projects, view, synced }: { projects: ProjectSummary[]; view: RemoteView; synced: boolean }) {
  const copy = useCopy(agentChoiceCopy)
  const remote = useCopy(remoteProjectsCopy)
  const storage = agentWorkspaceKey(view.identity.fingerprint)
  const [choice, setChoice] = useState(() => restore(storage))
  const [drafts, setDrafts] = useState<Record<string, AgentDraft>>({})
  const key = JSON.stringify([choice.project, choice.agent, choice.grant, choice.session])
  const change = (next: AgentSelection) => {
    writePref(storage, JSON.stringify(next))
    setChoice(next)
  }
  const machine = `${view.identity.name} · ${view.identity.fingerprint}`
  const project = projects.find((p) => p.id === choice.project)
  const targets = projects.map((p) => ({
    value: p.id,
    label: p.remote
      ? `${remoteProjectLabel(p.title ?? p.name, p.remote)} · ${remote.status[p.remote.status]}`
      : `${p.title ?? p.name} · ${copy.local} (${view.identity.name})`,
  }))
  const agents = [
    { value: local, label: `${project?.remote ? 'Codex' : copy.localAgents} · ${copy.local} (${view.identity.name})` },
    ...(view.agents ?? []).flatMap(({ peerId, grant }) => {
      const peer = view.grantors.find((item) => item.id === peerId)
      return peer?.confirmed && peer.online && !view.agentSyncPending?.includes(peerId)
        ? [{ value: agentKey(peerId, grant), label: `Codex · ${peer.name} · ${peer.fingerprint}` }]
        : []
    }),
  ]
  const here = choice.agent === local
  const agentIssue = agentProblem(view, choice)
  const grant = !agentIssue && project && synced ? (here ? localAgentGrant : projectGrant)(view, choice, project) : null
  const { request, refresh } = useInspection(choice, grant)
  const status = project?.remote?.status
  let issue = project?.problem ?? null
  if (agentIssue) issue = copy[agentIssue]
  else if (choice.project && !project) issue = copy.projectMissing
  else if (status && status !== 'online') issue = copy.projectProblem[status]
  return (
    <section
      className="mx-4 mb-5 max-w-290 space-y-3 rounded-xl border bg-card p-3 text-sm sm:p-4"
      data-agent-workspace
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-medium">
          <MonitorSmartphone className="size-4" aria-hidden />
          {copy.title}
        </h2>
        <span className="break-all text-muted-foreground text-xs">
          {copy.operator} · {machine}
        </span>
      </div>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <Picker
          wrap
          label={copy.project}
          items={targets}
          value={choice.project}
          placeholder={choice.project ? copy.projectUnavailable : copy.choose}
          change={(id) => change({ ...choice, project: id, session: undefined })}
        />
        <Picker
          wrap
          label={copy.agent}
          items={agents}
          value={here ? local : agentKey(choice.agent, choice.grant)}
          placeholder={copy.agentUnavailable}
          change={(value) => {
            const item = view.agents?.find((item) => agentKey(item.peerId, item.grant) === value)
            if (item || value === local)
              change({ agent: item?.peerId ?? local, grant: item?.grant ?? '', project: choice.project })
          }}
        />
      </div>
      {issue ? (
        <p role="status" className="wrap-anywhere">
          <ErrorText text={issue} />
        </p>
      ) : view.agentSyncPending?.length ? (
        <p className="wrap-anywhere text-muted-foreground text-xs">
          {copy.sync(
            view.grantors
              .filter((peer) => view.agentSyncPending?.includes(peer.id))
              .map((peer) => peer.name)
              .join(', '),
          )}
        </p>
      ) : here && agents.length === 1 && view.grantors.every((peer) => !peer.confirmed || peer.online) ? (
        <p className="text-muted-foreground text-xs">{copy.noAgents}</p>
      ) : null}
      {!agentIssue && project ? (
        here ? (
          <OpenLocal
            key={project.id}
            project={project}
            issue={issue}
            request={request}
            refresh={refresh}
            readable={!!grant}
          />
        ) : (
          <AgentSession
            key={key}
            available={!issue}
            request={request}
            refresh={refresh}
            draftKey={key}
            draft={drafts[key]}
            setDrafts={setDrafts}
            machine={project.remote?.machine ?? view.identity.name}
            change={change}
          />
        )
      ) : null}
    </section>
  )
}

function OpenLocal({
  project,
  issue,
  request,
  refresh,
  readable,
}: {
  project: ProjectSummary
  issue: string | null
  request: Inspection
  refresh: () => void
  readable: boolean
}) {
  const copy = useCopy(agentChoiceCopy)
  const remote = !!project.remote || isRemoteProject(project.id)
  const active = useRef<Inspection | null>(null)
  const [result, setResult] = useState<{ request: Inspection; problem: string | null } | null>(null)
  const check = useCallback(
    async (open: boolean) => {
      if (!currentInspection(request, active.current)) return
      setResult(null)
      try {
        const { problem } = await api<{ problem: string | null }>('/api/remote/agents/local', {
          method: 'POST',
          body: { project: request.choice.project },
        })
        if (!currentInspection(request, active.current)) return
        if (open && problem === null) navigate(draftPath(request.choice.project))
        setResult({ request, problem: problem === null ? null : problem || copy.checkAgain })
      } catch (error) {
        if (currentInspection(request, active.current))
          setResult({ request, problem: (error as Error).message || copy.checkAgain })
      }
    },
    [request, copy.checkAgain],
  )
  useLayoutEffect(() => {
    if (!remote || issue || !readable) return
    active.current = request
    return () => {
      active.current = null
    }
  }, [remote, issue, readable, request])
  useEffect(() => {
    if (remote && !issue && readable) void check(false)
  }, [remote, issue, readable, check])
  if (issue) return null
  if (!remote)
    return (
      <Button size="sm" onClick={() => navigate(draftPath(project.id))}>
        {copy.open}
      </Button>
    )
  if (!readable)
    return (
      <p role="status" className="wrap-anywhere">
        {copy.readRequired}
      </p>
    )
  const problem =
    request.stale || !request.grant ? copy.checkAgain : result?.request === request ? result.problem : undefined
  if (problem === undefined) return <p className="text-muted-foreground text-xs">{copy.checking}</p>
  if (problem)
    return (
      <div className="space-y-2">
        <ErrorText text={problem} />
        <Button variant="outline" size="sm" onClick={refresh}>
          {copy.refresh}
        </Button>
      </div>
    )
  return (
    <Button size="sm" onClick={() => void check(true)}>
      {copy.open}
    </Button>
  )
}

function AgentSession({
  request,
  refresh,
  change,
  machine,
  available,
  draftKey,
  draft,
  setDrafts,
}: {
  request: Inspection
  refresh: () => void
  change: (choice: AgentSelection) => void
  machine: string
  available: boolean
  draftKey: string
  draft?: AgentDraft
  setDrafts: Dispatch<SetStateAction<Record<string, AgentDraft>>>
}) {
  const copy = useCopy(agentChoiceCopy)
  const remote = useCopy(remoteProjectsCopy)
  const { choice, grant } = request
  const language = useLanguage()
  const [result, setResult] = useState<{ request: Inspection; view: AgentChoice } | null>(null)
  const view = result?.view
  const [error, setError] = useState('')
  const active = useRef<Inspection | null>(null)
  useLayoutEffect(() => {
    active.current = request
    return () => {
      active.current = null
    }
  }, [request])
  const [initial, setInitial] = useState(() => newAgentDraft(choice.session))
  const current = view?.sessions.find((item) => item.id === choice.session)
  const pending = !!current && current.state !== 'idle'
  const activeDraft = draft ?? initial
  const { session, text, busy, unknown, files } = activeDraft
  const stamp = authorizedStamp(request, result?.request, view?.stamp)
  const cards = stamp && draft?.stamp === stamp ? draft.cards : []
  const blockedBySession = !available || !!busy || pending || !!unknown || !!error || !!view?.problem
  const blocked = blockedBySession || !stamp
  const canUpload = !blocked && !!grant?.edit && !!view?.scopes.includes('edit')
  const previous = result?.request.grant
  const checking =
    !blockedBySession &&
    request !== result?.request &&
    grant?.edit &&
    previous?.edit &&
    grant.generation === previous.generation &&
    grant.expiresAt === previous.expiresAt &&
    view?.scopes.includes('edit')
  const uploadStamp = canUpload ? stamp : checking ? view?.stamp : null
  const threadKey = draftThreadKey(activeDraft, uploadStamp)
  const expiresAt = grant?.expiresAt ?? 0
  const access = useMemo(() => new AttachmentAccess(threadKey, expiresAt, files), [threadKey, expiresAt, files])
  useLayoutEffect(() => {
    access.update(canUpload ? 'verified' : checking ? 'checking' : 'closed')
  }, [access, canUpload, checking])
  useLayoutEffect(() => () => access.update('closed'), [access])
  const update = useCallback(
    (apply: (current: AgentDraft) => Partial<AgentDraft>) => {
      setDrafts((all) => {
        const current = all[draftKey] ?? initial
        return { ...all, [draftKey]: { ...current, ...apply(current) } }
      })
    },
    [draftKey, initial, setDrafts],
  )
  const cardsRef = useRef(cards)
  cardsRef.current = cards
  const addCard = useCallback(
    async (card: HandoffDraft) => {
      if (!stamp || !access.allowed()) return false
      update((current) => {
        const previous = current.stamp === stamp ? current.cards : []
        return { stamp, cards: previous.some((item) => item.key === card.key) ? previous : [...previous, card] }
      })
      return true
    },
    [update, stamp, access],
  )
  const input = useRef<HTMLInputElement>(null)
  const {
    uploads,
    receive: receiveFiles,
    cancel,
    retry,
    resume,
  } = useFileReceiver({
    projectId: choice.project,
    thread: { id: canUpload ? threadKey : '', title: current?.title ?? copy.fresh },
    generation: null,
    uploadOnly: true,
    access,
    cardsRef,
    addCard,
    insertText: () => {},
  })
  const receive: typeof receiveFiles = (files) => {
    if (!access.allowed()) return
    update(() => ({ session }))
    receiveFiles(files)
  }
  useEffect(() => {
    if (request.stale) return
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    async function inspect() {
      if (active.current !== request) return
      try {
        const next = await api<AgentChoice>('/api/remote/agents/inspect', { method: 'POST', body: request.choice })
        if (!alive || active.current !== request) return
        setResult({ request, view: next })
        setError('')
        if (next.sessions.some((item) => item.id === choice.session && item.state !== 'idle'))
          timer = setTimeout(inspect, 2500)
      } catch (reason) {
        if (alive && active.current === request) setError((reason as Error).message)
      }
    }
    void inspect()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [choice.session, request])
  const clearDraft = (nextSession?: string) => {
    setInitial(newAgentDraft(nextSession))
    setDrafts((all) => {
      const next = { ...all }
      delete next[draftKey]
      return next
    })
  }
  const send = async () => {
    if (
      blocked ||
      uploads.length ||
      files.snapshot().some((item) => item.target === threadKey) ||
      !authorizedStamp(request, active.current, stamp)
    )
      return
    const message = [...cards.map((card) => card.text), text.trim()].filter(Boolean).join('\n\n')
    if (!message) return
    update(() => ({ busy: true }))
    try {
      const result = await api<{ session: string }>('/api/remote/agents/submit', {
        method: 'POST',
        body: { ...choice, session, stamp, id: randomUuid(), language, text: message },
      })
      if (result?.session !== session) throw new Error(copy.receipt)
      clearDraft(choice.session)
      if (active.current !== request) return
      if (!choice.session) change({ ...choice, session })
      else refresh()
    } catch (reason) {
      const uncertain = !(reason instanceof ApiError) || reason.status === 0 || reason.status >= 500
      update(() => ({ busy: false, unknown: uncertain }))
      if (active.current === request) setError((reason as Error).message)
    }
  }

  return (
    <div className="min-w-0 space-y-3 border-t pt-3">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Picker
            label={copy.history}
            value={choice.session ?? fresh}
            placeholder={copy.sessionUnavailable}
            items={[
              { value: fresh, label: copy.fresh },
              ...(view?.sessions ?? []).map((item) => ({
                value: item.id,
                label: `${item.title} · ${copy.state[item.state]}`,
              })),
            ]}
            change={(value) => change({ ...choice, session: value === fresh ? undefined : value })}
          />
        </div>
        <Button variant="outline" size="sm" aria-label={copy.refresh} disabled={busy} onClick={refresh}>
          <RefreshCw aria-hidden />
          {copy.refresh}
        </Button>
      </div>
      {!request.stale && !view && !error ? <p className="text-muted-foreground text-xs">{copy.checking}</p> : null}
      {available && (request.stale || (!grant && view && !view.problem && !error)) ? (
        <p role="status">{copy.recheck}</p>
      ) : null}
      {available && !request.stale && (error || view?.problem) ? (
        <ErrorText text={error || view?.problem || ''} />
      ) : null}
      {unknown ? (
        <div className="space-y-1">
          <p className="text-warning-foreground text-xs">{copy.receipt}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              clearDraft()
              change({ ...choice, session: undefined })
            }}
          >
            {copy.discard}
          </Button>
        </div>
      ) : null}
      {stamp && view?.scopes.length ? (
        <p className="text-muted-foreground text-xs">
          {remote.scopes} · {view.scopes.map((scope) => remote.scopeNames[scope]).join(' / ')} ·{' '}
          {remote.previewThere(machine)}
        </p>
      ) : null}
      {view?.entries.length ? (
        <div className="max-h-80 space-y-3 overflow-auto rounded-lg bg-muted/40 p-3" data-agent-entries>
          {view.entries.map((entry) => (
            <div key={entry.seq} className="wrap-anywhere whitespace-pre-wrap">
              {entry.kind === 'tool' ? (
                <details>
                  <summary className="cursor-pointer text-muted-foreground text-xs">
                    {entry.text.split('\n')[0]}
                  </summary>
                  {entry.text}
                </details>
              ) : (
                <p className={entry.kind === 'user' ? 'font-medium' : 'text-sm'}>
                  {entry.kind === 'changes' ? `${copy.changes} · ` : null}
                  {entry.text}
                </p>
              )}
              {entry.image ? (
                <img className="mt-1 max-h-56 max-w-full rounded-md" src={entry.image} alt={copy.preview} />
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      {uploads.map((upload) => (
        <div key={`${upload.batchId}:${upload.key}`} className="flex min-w-0 items-center gap-2">
          {upload.attachment ? (
            <span className="min-w-0 wrap-anywhere">
              {upload.name} · {upload.attachment === 'failed' ? copy.attachmentFailed : copy.attaching}
            </span>
          ) : (
            <span className="truncate">
              {upload.name} · {Math.floor((100 * upload.sent) / Math.max(1, upload.size))}%
            </span>
          )}
          {upload.error || upload.resumable ? (
            <>
              {upload.error ? <ErrorText text={upload.error} /> : null}
              <Button
                variant="ghost"
                size="sm"
                disabled={!canUpload}
                onClick={() => {
                  if (access.allowed()) (upload.resumable ? resume : retry)(upload.key)
                }}
              >
                {copy.retry}
              </Button>
            </>
          ) : null}
          <Button variant="ghost" size="sm" aria-label={copy.remove} onClick={() => cancel(upload.key)}>
            <X aria-hidden />
          </Button>
        </div>
      ))}
      {cards.map((card) => (
        <Button
          key={card.key}
          variant="outline"
          size="sm"
          className="max-w-full"
          disabled={busy}
          onClick={() => update((current) => ({ cards: current.cards.filter((other) => other !== card) }))}
        >
          <span className="truncate">{card.title}</span>
          <X aria-label={copy.remove} />
        </Button>
      ))}
      <Textarea
        aria-label={copy.message}
        disabled={blocked}
        value={text}
        placeholder={copy.message}
        onChange={(event) => {
          const value = event.target.value
          update(() => ({ text: value }))
        }}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault()
          event.stopPropagation()
          if (canUpload) receive(splitTransfer(event.dataTransfer))
        }}
        onPaste={(event) => {
          if (canUpload && event.clipboardData.files.length) {
            event.preventDefault()
            receive(splitTransfer(event.clipboardData))
          }
        }}
      />
      <div className="flex items-center justify-between gap-2">
        <input
          key={canUpload ? stamp : null}
          ref={input}
          hidden
          type="file"
          multiple
          onChange={(event) => {
            if (canUpload) receive({ files: Array.from(event.target.files ?? []), folders: [] })
            event.target.value = ''
          }}
        />
        <Button
          size="sm"
          variant="ghost"
          disabled={!canUpload}
          onClick={() => access.allowed() && input.current?.click()}
        >
          <Paperclip aria-hidden />
          {copy.files}
        </Button>
        <Button
          size="sm"
          disabled={blocked || !!uploads.length || (!cards.length && !text.trim())}
          onClick={() => void send()}
        >
          <ArrowUp aria-hidden />
          {busy ? copy.sending : pending ? copy.state[current.state] : copy.send}
        </Button>
      </div>
    </div>
  )
}
