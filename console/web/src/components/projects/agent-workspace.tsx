import { ASSET_ITEM_KEY } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { StatusMark } from '@dfs/ui/components/status-mark'
import { Button } from '@dfs/ui/components/ui/button'
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@dfs/ui/components/ui/select'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { randomUuid } from '@dfs/ui/lib/random-uuid'
import { ArrowUp, CircleCheck, CircleHelp, MonitorSmartphone, Paperclip, RefreshCw, X } from 'lucide-react'
import {
  createContext,
  type Dispatch,
  type ReactNode,
  type Ref,
  type SetStateAction,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  type AgentDraft,
  type AgentSubmission,
  agentSubmissionState,
  draftThreadKey,
  newAgentDraft,
  parseAgentSubmission,
  removeSubmittedDraft,
} from '@/lib/agent-draft'
import { ApiError, api } from '@/lib/api'
import { subscribeConsoleEvents } from '@/lib/events'
import { splitTransfer } from '@/lib/file-drop'
import type { HandoffDraft } from '@/lib/handoff'
import { useCopy, useLanguage } from '@/lib/language'
import {
  AGENT_SUBMISSION_PREFIX,
  agentSubmissionKey,
  agentWorkspaceKey,
  hasAgentWorkspace,
  readPref,
  subscribePrefs,
  writePref,
} from '@/lib/layout-prefs'
import { useCachedProjectList } from '@/lib/projects'
import { checkWhenVisible, transientRemoteError, useRemote } from '@/lib/remote'
import { remoteProjectLabel } from '@/lib/remote-project-label'
import { navigate } from '@/lib/router'
import { draftPath } from '@/lib/routes'
import { AttachmentAccess } from '@/lib/uploads/attachment-access'
import { isRemoteProject } from '@/lib/uploads/center'
import {
  type AgentChoice,
  type AgentSelection,
  type AgentSessionView,
  availableRemoteScopes,
  type ProjectSummary,
  type RemoteView,
} from '../../../../shared/api'
import { agentChoiceCopy } from '../../copy/components/projects/agent-choice'
import { remoteProjectsCopy } from '../../copy/components/projects/remote-projects'
import { UploadingCard } from '../chat/composer-cards'
import { useFileReceiver } from '../chat/use-file-receiver'
import {
  alignInspection,
  authorizedStamp,
  currentInspection,
  type Inspection,
  inspectionDelay,
  localAgentGrant,
  projectGrant,
} from './agent-access'
import { AgentEntries } from './agent-entries'
import { type AgentQuestion, AgentQuestions, QuestionInbox, usePublishQuestions } from './agent-questions'
import { PluginIssues } from './remote-status'

const local = 'local'
const fresh = 'new'
const discardMarker = 'discarded'
type Choice = { value: string; label: string }
const agentKey = (peerId: string, grant: string) => JSON.stringify([peerId, grant])
function Picker({
  label,
  items,
  value,
  change,
  placeholder,
  trigger,
}: {
  label: string
  items: Choice[]
  value: string
  change: (value: string) => void
  placeholder?: string
  trigger?: Ref<HTMLButtonElement>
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
        <SelectTrigger ref={trigger} aria-label={label} className="min-w-0">
          <SelectValue className="wrap-anywhere whitespace-normal py-1" placeholder={placeholder} />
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

function restore(saved: string | null): AgentSelection {
  try {
    const value = JSON.parse(saved ?? 'null')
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

type Drafts = Record<string, AgentDraft>
const DraftContext = createContext<[Drafts, Dispatch<SetStateAction<Drafts>>] | null>(null)

function hasDelegation() {
  return hasAgentWorkspace((saved) => {
    const { project, agent, grant } = restore(saved)
    return !!project && agent !== local && !!grant
  })
}

export function AgentInboxProvider({ children, projectsPage }: { children: ReactNode; projectsPage: boolean }) {
  const [questions, publish] = useState<AgentQuestion[]>([])
  const focus = useRef<AgentSelection | null>(null)
  const inbox = useMemo(() => ({ publish, focus }), [])
  useLayoutEffect(() => {
    if (!projectsPage) focus.current = null
  }, [projectsPage])
  const [drafts, setDrafts] = useState<Drafts>({})
  const draftState = useMemo(() => [drafts, setDrafts] as [Drafts, typeof setDrafts], [drafts])
  useLayoutEffect(() => {
    function discard(event: StorageEvent) {
      const key = event.key
      if (!key?.startsWith(AGENT_SUBMISSION_PREFIX) || event.newValue !== discardMarker) return
      const sent = parseAgentSubmission(event.oldValue)
      if (sent) setDrafts((all) => removeSubmittedDraft(all, key, sent))
    }
    window.addEventListener('storage', discard)
    return () => window.removeEventListener('storage', discard)
  }, [])
  const remembered = useSyncExternalStore(subscribePrefs, () => !projectsPage && hasDelegation())
  return (
    <QuestionInbox value={inbox}>
      <AgentQuestions value={questions}>
        <DraftContext value={draftState}>
          {remembered ? <FollowAgent /> : null}
          {children}
        </DraftContext>
      </AgentQuestions>
    </QuestionInbox>
  )
}

function FollowAgent() {
  const remote = useRemote({ retry: true })
  const list = useCachedProjectList()
  const { view, error, recovering } = remote
  if (!view?.grantor || !view.agents || !list || error || recovering) return null
  return <AgentList key={view.identity.fingerprint} view={view} projects={list.projects} />
}

function AgentList({ view, projects }: { view: RemoteView; projects: ProjectSummary[] }) {
  const storage = agentWorkspaceKey(view.identity.fingerprint)
  const saved = useSyncExternalStore(subscribePrefs, () => readPref(storage))
  const { agent, project: projectId, grant: access } = restore(saved)
  const choice = useMemo(() => ({ agent, project: projectId, grant: access }), [agent, projectId, access])
  const project = projects.find((p) => p.id === projectId)
  const grant =
    choice.agent !== local && project && !agentProblem(view, choice) ? projectGrant(view, choice, project) : null
  const { request } = useInspection(view.identity.fingerprint, choice, grant, !grant)
  const { result, error } = useAgentHistory(request)
  const name = view.grantors.find((item) => item.id === choice.agent)?.name ?? ''
  usePublishQuestions(request, result, error, name, (session) => {
    writePref(storage, JSON.stringify({ ...choice, session }))
    navigate('/')
  })
  return null
}

export function AgentWorkspace({
  projects,
  remote,
}: {
  projects: ProjectSummary[]
  remote: ReturnType<typeof useRemote>
}) {
  const copy = useCopy(agentChoiceCopy)
  const { view, error, recovering } = remote
  if (!view?.grantor || !view.agents || !view.grantors.some((peer) => peer.confirmed)) return null
  return (
    <>
      {error ? (
        <div className="mx-4 mb-2">
          <ErrorText text={error} />
          <Button variant="outline" size="sm" onClick={remote.reload}>
            {copy.refresh}
          </Button>
        </div>
      ) : null}
      <Workspace
        key={view.identity.fingerprint}
        projects={projects}
        view={view}
        synced={!error}
        recovering={recovering}
      />
    </>
  )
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

function submissionKeyFor(fingerprint: string, choice: AgentSelection, session: string | undefined) {
  return agentSubmissionKey(fingerprint, JSON.stringify([choice.project, choice.agent, choice.grant, session]))
}

function useInspection(fingerprint: string, choice: AgentSelection, grant: Inspection['grant'], suspended: boolean) {
  const [request, setRequest] = useState<Inspection>({ choice, grant })
  const aligned = alignInspection(request, choice, grant, suspended)
  if (aligned !== request) setRequest(aligned)
  const refresh = () => setRequest({ choice, grant })
  const onSubmission = useEffectEvent((event: StorageEvent) => {
    if (
      !grant ||
      suspended ||
      choice.agent === local ||
      event.newValue !== null ||
      !event.key?.startsWith(agentSubmissionKey(fingerprint, ''))
    )
      return
    const sent = parseAgentSubmission(event.oldValue)
    if (
      !sent ||
      (event.key !== submissionKeyFor(fingerprint, choice, sent.session) &&
        event.key !== submissionKeyFor(fingerprint, choice, undefined))
    )
      return
    if (!readPref(submissionKeyFor(fingerprint, choice, choice.session))) refresh()
  })
  useLayoutEffect(() => {
    window.addEventListener('storage', onSubmission)
    return () => window.removeEventListener('storage', onSubmission)
  }, [])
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
  return { request, refresh, setRequest }
}

function Workspace({
  projects,
  view,
  synced,
  recovering,
}: {
  projects: ProjectSummary[]
  view: RemoteView
  synced: boolean
  recovering: boolean
}) {
  const copy = useCopy(agentChoiceCopy)
  const remote = useCopy(remoteProjectsCopy)
  const storage = agentWorkspaceKey(view.identity.fingerprint)
  const [choice, setChoice] = useState(() => restore(readPref(storage)))
  const sessionPicker = useRef<HTMLButtonElement>(null)
  const previous = useRef(choice)
  useLayoutEffect(() => {
    const prior = previous.current
    previous.current = choice
    if (
      prior.session !== choice.session &&
      prior.agent === choice.agent &&
      prior.project === choice.project &&
      document.activeElement === document.body
    )
      sessionPicker.current?.focus()
  }, [choice])
  const localDrafts = useState<Drafts>({})
  const [drafts, setDrafts] = useContext(DraftContext) ?? localDrafts
  const submissionKey = submissionKeyFor(view.identity.fingerprint, choice, choice.session)
  const change = (next: AgentSelection, received?: Inspection['received']) => {
    if (received) setRequest({ choice: next, grant, received })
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
  const suspended = !here && (!synced || recovering || !!agentIssue || project?.remote?.status === 'offline')
  const { request, refresh, setRequest } = useInspection(view.identity.fingerprint, choice, grant, suspended)
  const onStorage = useEffectEvent((event: StorageEvent) => {
    if (event.key !== submissionKey || event.newValue !== discardMarker) return
    const sent = parseAgentSubmission(event.oldValue)
    if (!sent) return
    if (drafts[submissionKey]?.submission?.id === sent.id) setRequest({ choice, grant, discarded: true })
  })
  useLayoutEffect(() => {
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  const status = project?.remote?.status
  let issue = project?.problem ?? null
  if (!here && recovering) issue = copy.reconnecting
  else if (agentIssue) issue = copy[agentIssue]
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
          label={copy.project}
          items={targets}
          value={choice.project}
          placeholder={choice.project ? copy.projectUnavailable : copy.choose}
          change={(id) => change({ ...choice, project: id, session: undefined })}
        />
        <Picker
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
      {(!agentIssue || agentIssue === 'agentOffline' || agentIssue === 'agentPending') && project ? (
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
            trigger={sessionPicker}
            key={submissionKey}
            available={!issue}
            request={request}
            refresh={refresh}
            submissionKey={submissionKey}
            draft={drafts[submissionKey]}
            setDrafts={setDrafts}
            agentName={view.grantors.find((item) => item.id === choice.agent)?.name ?? ''}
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

async function inspectAgent(choice: AgentSelection, sent?: AgentSubmission | null): Promise<AgentChoice> {
  const inspect = (body: AgentSelection & { task?: string }) =>
    api<AgentChoice>('/api/remote/agents/inspect', { method: 'POST', body })
  if (!sent) return inspect(choice)
  const selection = { ...choice, session: sent.session }
  try {
    return await inspect({ ...selection, task: sent.id })
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 400) throw error
    return { ...(await inspect(selection)), receiptUnavailable: true }
  }
}

function useAgentHistory(
  request: Inspection,
  submissionKey?: string,
  draft?: AgentDraft,
  accept?: (sent: AgentSubmission, view: AgentChoice) => void,
) {
  const { choice } = request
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
  const [sending, setSending] = useState<string | null>(null)
  const saved = useSyncExternalStore(subscribePrefs, () => (submissionKey ? readPref(submissionKey) : null))
  const shared = useMemo(() => parseAgentSubmission(saved, choice.session), [saved, choice.session])
  const { submission, detached, busy } = agentSubmissionState(draft, shared, sending)
  const [verifying, setVerifying] = useState<Inspection | null>(null)
  useEffect(
    () =>
      subscribeConsoleEvents({
        onEvent: () => {},
        onDrop: () => {
          active.current = null
          setSending(null)
          setVerifying(null)
        },
      }),
    [],
  )
  const checked = useEffectEvent((sent: AgentSubmission, next: AgentChoice) => accept?.(sent, next))
  useEffect(() => {
    if (request.stale) return
    let alive = true
    let cancel: (() => void) | undefined
    async function inspect(snapshot?: AgentChoice, follow?: AgentChoice) {
      if (active.current !== request || (request.grant && request.grant.expiresAt <= Date.now())) return
      const sent = submissionKey ? (detached ?? parseAgentSubmission(readPref(submissionKey), choice.session)) : null
      if (sent) setVerifying(request)
      try {
        const previous = follow?.sessions.find((item) => item.id === choice.session)
        let next: AgentChoice
        if (sent) next = await inspectAgent(request.choice, sent)
        else if (follow && previous?.state === 'idle') {
          const list = await inspectAgent({ ...request.choice, session: undefined })
          if (!alive || active.current !== request) return
          const selected = list.sessions.find((item) => item.id === choice.session)
          next =
            list.stamp &&
            list.stamp === follow.stamp &&
            selected?.state === 'idle' &&
            selected.lineage === previous.lineage &&
            selected.updatedAt === previous.updatedAt &&
            selected.outcome === previous.outcome
              ? { ...list, entries: follow.entries }
              : await inspectAgent(request.choice)
        } else next = snapshot ?? (await inspectAgent(request.choice))
        if (!alive || active.current !== request) return
        if (
          sent &&
          !next.receiptUnavailable &&
          next.accepted === sent.id &&
          next.stamp &&
          next.sessions.some((item) => item.id === sent.session)
        ) {
          checked(sent, next)
          return
        }
        setResult({ request, view: next })
        setError('')
        const delay = !sent && inspectionDelay(next)
        if (delay) cancel = checkWhenVisible(() => void inspect(undefined, next), delay)
      } catch (reason) {
        if (!alive || active.current !== request) return
        setError((reason as Error).message)
        if (!sent && currentInspection(request, active.current) && transientRemoteError(reason))
          cancel = checkWhenVisible(() => void inspect(undefined, follow), follow ? inspectionDelay(follow) : 2500)
      } finally {
        if (alive && active.current === request) setVerifying(null)
      }
    }
    if (!document.hidden) void inspect(request.received?.view)
    else cancel = checkWhenVisible(() => void inspect(), 0)
    return () => {
      alive = false
      cancel?.()
    }
  }, [choice.session, request, submissionKey, detached])
  return { result, view, error, setError, active, submission, busy, setSending, verifying }
}

function AgentSession({
  trigger,
  agentName,
  request,
  refresh,
  change,
  machine,
  available,
  submissionKey,
  draft,
  setDrafts,
}: {
  request: Inspection
  refresh: () => void
  change: (choice: AgentSelection, received?: Inspection['received']) => void
  machine: string
  agentName: string
  available: boolean
  trigger: Ref<HTMLButtonElement>
  submissionKey: string
  draft?: AgentDraft
  setDrafts: Dispatch<SetStateAction<Record<string, AgentDraft>>>
}) {
  const copy = useCopy(agentChoiceCopy)
  const remote = useCopy(remoteProjectsCopy)
  const { choice, grant, received } = request
  const language = useLanguage()
  const { result, view, error, setError, active, submission, busy, setSending, verifying } = useAgentHistory(
    request,
    submissionKey,
    draft,
    (sent, next) => accept(sent, next),
  )
  usePublishQuestions(request, result, error, agentName, (session) => change({ ...choice, session }))
  const [initial, setInitial] = useState(() => newAgentDraft(choice.session))
  const current = view?.sessions.find((item) => item.id === choice.session)
  const statusOf = (item: AgentSessionView) => {
    if (request.stale || error || request !== result?.request) return copy.lastKnown
    if (!view?.stamp || !available) return copy.historyOnly
    return item.state === 'idle' && item.outcome ? copy.outcome[item.outcome] : copy.state[item.state]
  }
  const mark = (item: AgentSessionView) => {
    if (!available || !view?.stamp || request.stale || error || request !== result?.request) return null
    const kind = item.state !== 'idle' ? item.state : item.outcome === 'failed' ? 'failed' : null
    return kind ? (
      <span aria-hidden className="flex">
        <StatusMark kind={kind} label={statusOf(item)} />
      </span>
    ) : null
  }
  const others = view?.sessions.filter((item) => item.id !== choice.session)
  const pending = available && !!current && current.state !== 'idle'
  const activeDraft = draft ?? initial
  const { session, text, files } = activeDraft
  const localTask = useRef(draft?.submission?.id)
  useLayoutEffect(() => {
    localTask.current = draft?.submission?.id
  }, [draft?.submission])
  const unknown = submission && !busy
  const retained = !!draft && received?.retainedDraft === draft.uploadId && !error
  const verifyingReceipt = verifying === request
  const checkButton = useRef<HTMLButtonElement>(null)
  const receivedLabel = useRef<HTMLParagraphElement>(null)
  const previousBusy = useRef(false)
  useLayoutEffect(() => {
    if (document.activeElement === document.body) {
      if (previousBusy.current && unknown) checkButton.current?.focus()
      else if ((received || request.discarded) && !submission) receivedLabel.current?.focus()
    }
    previousBusy.current = busy
  }, [busy, unknown, received, request.discarded, submission])
  const stamp = authorizedStamp(request, result?.request, view?.stamp)
  const answerId = useId()
  const question = submission && submission.answerTo !== current?.question?.task ? undefined : current?.question
  const replying = !!question || !!submission?.answerTo
  const cards = !replying && stamp && draft?.stamp === stamp && (!submission || draft.submission) ? draft.cards : []
  const prompt = question && view?.entries.find((entry) => entry.seq === question.seq && entry.kind === 'notice')
  const answer = draft?.answer?.task === question?.task ? (draft?.answer?.text ?? '') : ''
  const answering = !!prompt && !!question && !!stamp && available && !submission && !view?.problem && !error
  const inbox = useContext(QuestionInbox)
  const answerInput = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const target = inbox?.focus.current
    if (!target || !inbox || (result?.request !== request && !error)) return
    inbox.focus.current = null
    if (
      answering &&
      target.agent === choice.agent &&
      target.grant === choice.grant &&
      target.project === choice.project &&
      target.session === choice.session
    ) {
      const frame = requestAnimationFrame(() => {
        const active = document.activeElement
        if (
          active === document.body ||
          active?.matches('[data-sidebar-needs-you], [data-mobile-menu-trigger]') ||
          active?.closest('[data-inbox-popup][data-ending-style]')
        )
          answerInput.current?.focus()
      })
      return () => cancelAnimationFrame(frame)
    }
  }, [inbox, request, result, error, answering, choice])
  const blockedBySession = !available || !!submission || pending || !!view?.problem
  const editable = !blockedBySession && !!stamp
  const blocked = !editable || !!error
  const canUpload = !blocked && !!grant?.edit && !!view?.scopes.includes('edit')
  const previous = result?.request.grant
  const checking =
    !blockedBySession &&
    !error &&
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
        const current = all[submissionKey] ?? initial
        return { ...all, [submissionKey]: { ...current, ...apply(current) } }
      })
    },
    [submissionKey, initial, setDrafts],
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
  const forget = (sent: AgentSubmission, discard = false) => {
    const stored = parseAgentSubmission(readPref(submissionKey), choice.session)
    if (stored?.id === sent.id) {
      if (discard) writePref(submissionKey, discardMarker)
      writePref(submissionKey, null)
    } else if (localTask.current !== sent.id) return false
    setDrafts((all) => removeSubmittedDraft(all, submissionKey, sent))
    return true
  }
  const accept = (sent: AgentSubmission, view?: AgentChoice) => {
    if (currentInspection(request, active.current) && forget(sent))
      change(
        { ...choice, session: sent.session },
        {
          view,
          answered: !!sent.answerTo,
          retainedDraft: draft && !sent.answerTo && draft.uploadId !== sent.uploadId ? draft.uploadId : undefined,
        },
      )
  }
  const send = async () => {
    if (
      blocked ||
      uploads.length ||
      files.snapshot().some((item) => item.target === threadKey) ||
      !authorizedStamp(request, active.current, stamp)
    )
      return
    const media = cards.map((card) => card.text).join('\n')
    const message = media ? [media, text].filter(Boolean).join('\n\n') : text.trim()
    if (!message) return
    return submit(message)
  }
  const submit = async (message: string, answerTo?: string) => {
    if (
      answerTo &&
      (!message ||
        !answering ||
        !question?.ready ||
        question.task !== answerTo ||
        !authorizedStamp(request, active.current, stamp))
    )
      return
    if (parseAgentSubmission(readPref(submissionKey), choice.session)) return
    const sent = { id: randomUuid(), session, uploadId: activeDraft.uploadId, text: answerTo ? answer : text, answerTo }
    update(() => ({ submission: sent }))
    if (!answerTo) setInitial(newAgentDraft(choice.session))
    setSending(sent.id)
    writePref(submissionKey, JSON.stringify(sent))
    try {
      const result = await api<{ session: string; id: string }>('/api/remote/agents/submit', {
        method: 'POST',
        body: {
          ...choice,
          session,
          stamp,
          id: sent.id,
          language,
          text: message,
          media: !answerTo && cards.length ? cards.map((card) => card.source?.params[ASSET_ITEM_KEY]) : undefined,
          questions: true,
          answerTo,
        },
      })
      if (result?.session === session && result.id === sent.id) accept(sent)
    } catch (reason) {
      if (
        active.current !== request ||
        (parseAgentSubmission(readPref(submissionKey))?.id !== sent.id && localTask.current !== sent.id)
      )
        return
      if (reason instanceof ApiError && [400, 403, 409].includes(reason.status)) {
        update(() => ({ submission: undefined }))
        if (parseAgentSubmission(readPref(submissionKey))?.id === sent.id) writePref(submissionKey, null)
        setError(reason.message)
      }
    } finally {
      setSending((current) => (current === sent.id ? null : current))
    }
  }

  return (
    <div className="min-w-0 space-y-3 border-t pt-3">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Picker
            trigger={trigger}
            label={copy.history}
            value={choice.session ?? fresh}
            placeholder={copy.sessionUnavailable}
            items={[
              { value: fresh, label: copy.fresh },
              ...(view?.sessions ?? []).map((item) => ({
                value: item.id,
                label: `${item.title} · ${statusOf(item)}`,
              })),
            ]}
            change={(value) => change({ ...choice, session: value === fresh ? undefined : value })}
          />
        </div>
        {!unknown ? (
          <Button
            variant="outline"
            size="sm"
            aria-label={copy.refresh}
            disabled={busy || request.stale}
            onClick={refresh}
          >
            <RefreshCw aria-hidden />
            {copy.refresh}
          </Button>
        ) : null}
      </div>
      {others?.length ? (
        <fieldset className="flex max-h-28 min-w-0 flex-wrap gap-1 overflow-auto p-1" aria-label={copy.others}>
          {others.map((item) => (
            <Button
              key={item.id}
              size="sm"
              variant="outline"
              className="min-w-0 max-w-full gap-2 focus-visible:ring-primary/60"
              onClick={() => change({ ...choice, session: item.id })}
            >
              <span className="truncate">{item.title}</span>
              {mark(item)}
              <span className="shrink-0 text-foreground/90">{statusOf(item)}</span>
            </Button>
          ))}
        </fieldset>
      ) : null}
      {!submission && !request.stale && request !== result?.request && !error ? (
        <p className="text-muted-foreground text-xs">{copy.checking}</p>
      ) : null}
      {available && (request.stale || (!grant && view && !view.problem && !error)) ? (
        <p role="status">{copy.recheck}</p>
      ) : null}
      {available && !request.stale && (error || view?.problem) ? (
        <p role="status" className="wrap-anywhere">
          <ErrorText text={error || view?.problem || ''} />
        </p>
      ) : null}
      {unknown ? (
        <div className="space-y-3 rounded-lg border border-warning/40 bg-warning/5 p-3">
          <div role="status" className="space-y-1">
            <p className="flex items-center gap-2 font-medium">
              <CircleHelp className="size-4 shrink-0 text-warning-foreground" aria-hidden />
              {verifyingReceipt ? copy.checkingReceipt : copy.receipt}
            </p>
            <p className="wrap-anywhere text-sm">
              {view?.receiptUnavailable
                ? copy.receiptUnavailable
                : submission.answerTo
                  ? copy.answerReceipt
                  : copy.receiptHint}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              ref={checkButton}
              aria-disabled={verifyingReceipt || request.stale}
              onClick={() => {
                if (!verifyingReceipt && !request.stale) refresh()
              }}
            >
              <RefreshCw aria-hidden />
              {copy.checkReceipt}
            </Button>
            <Button
              className="h-auto max-w-full whitespace-normal py-1"
              variant="ghost"
              size="sm"
              disabled={verifyingReceipt}
              onClick={() => {
                if (forget(submission, true)) change({ ...choice, session: undefined })
              }}
            >
              {submission.answerTo ? copy.discardAnswer : copy.discard}
            </Button>
          </div>
        </div>
      ) : busy || retained || received?.answered || ((received || request.discarded) && !draft) ? (
        <p role="status" ref={receivedLabel} tabIndex={-1} className="flex items-center gap-2 text-sm">
          {busy ? (
            copy.sending
          ) : request.discarded ? (
            copy.discarded
          ) : (
            <>
              <CircleCheck className="size-4 shrink-0 text-success-foreground" aria-hidden />
              {received?.answered ? copy.answerSent : retained ? copy.acceptedWithDraft : copy.accepted}
            </>
          )}
        </p>
      ) : null}
      {stamp && view?.scopes.length ? (
        <p className="wrap-anywhere text-muted-foreground text-xs">
          {remote.scopes} ·{' '}
          {availableRemoteScopes(view.scopes, view.pluginIssues)
            .map((scope) => remote.scopeNames[scope])
            .join(' / ')}{' '}
          · {remote.previewThere(machine)}
          <PluginIssues issues={view.pluginIssues} />
        </p>
      ) : null}
      {view?.entries.length ? (
        <AgentEntries entries={prompt ? view.entries.filter((entry) => entry !== prompt) : view.entries} />
      ) : null}
      {uploads.map((upload) => (
        <UploadingCard
          key={`${upload.batchId}:${upload.key}`}
          upload={upload}
          disabled={!canUpload}
          onCancel={() => cancel(upload.key)}
          onResume={() => {
            if (access.allowed()) resume(upload.key)
          }}
          onRetry={() => {
            if (access.allowed()) retry(upload.key)
          }}
        />
      ))}
      {cards.map((card) => (
        <div key={card.key} className="flex items-start gap-1 rounded-lg border p-1">
          <details className="group min-w-0 flex-1">
            <summary className="wrap-anywhere cursor-pointer truncate rounded-md px-2 py-1.5 font-medium outline-none group-open:whitespace-pre-wrap focus-visible:ring-2 focus-visible:ring-primary/60">
              <span className="group-open:hidden">{card.title}</span>
              <span className="hidden text-[13px] group-open:inline">{card.text}</span>
            </summary>
            <p className="px-2 pb-1 text-foreground/80 text-xs">{copy.mediaHint}</p>
          </details>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`${copy.remove} ${card.title}`}
            disabled={!!submission}
            onClick={(event) => {
              if (event.detail === 0)
                event.currentTarget.closest('[data-agent-workspace]')?.querySelector('textarea')?.focus()
              update((current) => ({ cards: current.cards.filter((other) => other !== card) }))
            }}
          >
            <X aria-hidden />
          </Button>
        </div>
      ))}
      {replying ? (
        <div className="space-y-2 rounded-lg border border-info/40 bg-info/5 p-3">
          <label htmlFor={answerId} className="block space-y-2">
            <span
              id={`${answerId}-prompt`}
              className="block wrap-anywhere whitespace-pre-wrap font-medium leading-relaxed"
            >
              {prompt?.text ?? copy.answer}
            </span>
            <Textarea
              ref={answerInput}
              key={question?.task}
              id={answerId}
              aria-label={copy.answer}
              aria-describedby={`${answerId}-prompt`}
              placeholder={copy.answer}
              className="[&_textarea]:max-h-44 [&_textarea]:placeholder:text-foreground/65"
              maxLength={64000}
              value={submission?.answerTo ? submission.text : answer}
              readOnly={!answering}
              onChange={(event) => {
                const value = event.target.value
                if (question && answering) update(() => ({ answer: { task: question.task, text: value } }))
              }}
            />
          </label>
          {question && !question.ready ? (
            <p role="status" className="text-foreground/80">
              {copy.finishing}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <p className="mr-auto text-sm text-foreground/80">{copy.answerHint}</p>
            <Button
              size="sm"
              loading={busy}
              disabled={!answering || !question?.ready || !answer.trim()}
              onClick={() => question && void submit(answer.trim(), question.task)}
            >
              <ArrowUp aria-hidden />
              {copy.sendAnswer}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <Textarea
            className="[&_textarea]:max-h-44"
            aria-label={copy.message}
            disabled={!editable && !unknown}
            readOnly={!!unknown}
            value={submission?.text ?? text}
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
              loading={busy}
              disabled={blocked || !!uploads.length || (!cards.length && !text.trim())}
              onClick={() => void send()}
            >
              <ArrowUp aria-hidden />
              {pending ? copy.state[current.state] : copy.send}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
