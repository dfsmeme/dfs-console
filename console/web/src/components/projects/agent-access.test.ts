import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type AgentSessionView, type ProjectSummary, type RemoteView, remoteProjectId } from '../../../../shared/api'
import {
  alignInspection,
  authorizedStamp,
  currentInspection,
  type Inspection,
  inspectionDelay,
  localAgentGrant,
  projectGrant,
} from './agent-access'
import { waitingSessions } from './agent-questions'

const choice = { agent: 'agent', grant: 'call', project: remoteProjectId('host', 'demo') }
const local = { id: 'demo', name: 'Demo', dir: '', title: null, openedAt: null, problem: null }
const peer = {
  id: choice.agent,
  name: 'Same',
  fingerprint: 'B',
  confirmed: true,
  online: true,
  lastSeenAt: null,
  address: null,
  problem: null,
}

function setup() {
  const project: ProjectSummary = {
    ...local,
    id: choice.project,
    remote: { machine: 'Same', fingerprint: 'C', status: 'online', scopes: ['read', 'edit'] },
  }
  const view: RemoteView = {
    identity: { name: 'Same', fingerprint: 'A' },
    grantors: [peer],
    agents: [{ peerId: choice.agent, grant: choice.grant }],
    grantor: {
      peers: [{ ...peer, id: 'onHost' }],
      grants: [
        {
          peerId: 'onHost',
          projectId: local.id,
          generation: 3,
          firstGeneration: 1,
          scopes: ['read'],
          expiresAt: 5000,
          revokedAt: null,
        },
      ],
      projects: [],
    },
    projects: [
      {
        peerId: 'host',
        peerName: 'Same',
        fingerprint: 'C',
        projectId: local.id,
        name: local.name,
        title: null,
        engine: null,
        generation: 1,
        status: 'online',
        scopes: ['read', 'edit'],
        expiresAt: 5000,
        limited: null,
      },
    ],
  }
  const current = () => projectGrant(view, choice, project)
  const request: Inspection = { choice, grant: current() }
  return { view, project, current, request, row: view.projects[0] }
}

describe('委托目标的可发状态', () => {
  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(1000)
  })
  afterEach(() => vi.restoreAllMocks())

  it('空闲不续查，只有待答时慢查，提问仍在收尾或另有任务运行时跟进进度', () => {
    const item: AgentSessionView = { id: 'a', state: 'waiting', title: 'Ask', updatedAt: 1, lineage: 'host' }
    const view = { stamp: 'ok', problem: null, entries: [], scopes: [], sessions: [item] }
    expect(inspectionDelay(view)).toBe(10_000)
    expect(inspectionDelay({ ...view, stamp: null })).toBe(0)
    expect(inspectionDelay({ ...view, problem: 'denied' })).toBe(0)
    expect(inspectionDelay({ ...view, sessions: [item, { ...item, id: 'b', state: 'running' }] })).toBe(2500)
    item.question = { task: 'ask', seq: 1, ready: false }
    expect(inspectionDelay(view)).toBe(2500)
    item.question.ready = true
    expect(inspectionDelay(view)).toBe(10_000)
    expect(inspectionDelay({ ...view, sessions: [{ ...item, state: 'idle', question: undefined }] })).toBe(0)
  })

  it('只列这次核对仍待答的委托，同名分开，已处理或失权的旧状态不计入', () => {
    const { request } = setup()
    const waiting: AgentSessionView = { id: 'a', state: 'waiting', updatedAt: 1, title: 'Same', lineage: 'host' }
    const view = {
      stamp: 'ok',
      problem: null,
      entries: [],
      scopes: [],
      sessions: [waiting, { ...waiting, id: 'b' }, waiting],
    }
    const result = { request, view }
    expect(waitingSessions(request, result, '').map((item) => item.id)).toEqual(['a', 'b'])
    view.sessions[2] = { ...waiting, state: 'idle' }
    expect(waitingSessions(request, result, '').map((item) => item.id)).toEqual(['b'])
    expect(waitingSessions({ ...request }, result, '')).toEqual([])
    expect(waitingSessions(request, result, 'offline')).toEqual([])
    expect(waitingSessions(request, { request, view: { ...view, stamp: null } }, '')).toEqual([])
    vi.mocked(Date.now).mockReturnValue(5000)
    expect(waitingSessions(request, result, '')).toEqual([])
  })

  it('相同清单继续有效，快速重授未见撤权清单也必须重查', () => {
    const { current, request, row } = setup()
    expect(alignInspection(request, choice, current())).toBe(request)
    expect(authorizedStamp(request, request, 'old')).toBe('old')
    row.generation++
    const stale = alignInspection(request, choice, current())
    expect(stale).not.toBe(request)
    expect(stale.grant).toEqual(current())
    expect(authorizedStamp(stale, request, 'old')).toBeNull()
    const explicit = alignInspection(stale, choice, current())
    expect(authorizedStamp(explicit, request, 'old')).toBeNull()
    expect(authorizedStamp(explicit, explicit, null)).toBeNull()
    expect(authorizedStamp(explicit, explicit, 'new')).toBe('new')
  })
  it('同一授权下项目或助手换版时重新核对，忽略旧答复和其他助手的变化', () => {
    const { view, current, request, row } = setup()
    const issue = { plugin: 'shotlist' as const, caller: 1, host: 2 }
    const agent = { peerId: choice.agent, grant: choice.grant, pluginIssues: [] as (typeof issue)[] }
    view.agents = [agent, { peerId: 'other', grant: 'other', pluginIssues: [issue] }]
    expect(alignInspection(request, choice, current())).toBe(request)
    row.pluginIssues = [issue]
    const changed = alignInspection(request, choice, current())
    expect(authorizedStamp(changed, request, 'old')).toBeNull()
    expect(authorizedStamp(changed, changed, 'checked')).toBe('checked')
    agent.pluginIssues = [issue]
    const restored = alignInspection(changed, choice, current())
    expect(authorizedStamp(restored, changed, 'old')).toBeNull()
    expect(alignInspection(restored, choice, current())).toBe(restored)
  })
  it.each(['revoked', 'offline', 'expired', 'unconfirmed'] as const)(
    '失效后相同清单重新出现也不复活旧检查 %s',
    (status) => {
      const { current, request, row } = setup()
      row.status = status
      expect(current()).toBeNull()
      const stale = alignInspection(request, choice, current())
      row.status = 'online'
      const restored = alignInspection(stale, choice, current())
      expect(restored.grant).toEqual(current())
      expect(authorizedStamp(restored, request, 'old')).toBeNull()
      expect(authorizedStamp(restored, restored, 'checked')).toBe('checked')
      expect(authorizedStamp(stale, stale, 'old')).toBeNull()
    },
  )
  it('已签收会话重连不复用旧快照，再次断线使在途核对失效', () => {
    const { request, current } = setup()
    const selected = { ...choice, session: 'selected' }
    const previous = { ...request, choice: selected, received: {} }
    const dropped = alignInspection(previous, selected, null, true)
    expect(dropped.stale).toBe(true)
    const checking = alignInspection(dropped, selected, current())
    const again = alignInspection(checking, selected, null, true)
    const restored = alignInspection(again, selected, current())
    expect(restored.received).toBeUndefined()
    expect(authorizedStamp(restored, checking, 'late')).toBeNull()
    expect(authorizedStamp(restored, restored, 'current')).toBe('current')
    expect(alignInspection(restored, selected, current())).toBe(restored)
  })
  it('相同代次的上次答复迟到不能替代点击刷新后的结果，动作前仍检查到期', () => {
    const { request } = setup()
    const refresh = { ...request }
    expect(authorizedStamp(refresh, request, 'old')).toBeNull()
    expect(authorizedStamp(refresh, refresh, 'new')).toBe('new')
    vi.mocked(Date.now).mockReturnValue(5000)
    expect(authorizedStamp(refresh, refresh, 'new')).toBeNull()
  })
  it('两份清单代次不一致、同名不同机和权限不明均不可用', () => {
    const { project, row, current } = setup()
    Object.assign(project.remote ?? {}, { generation: 2 })
    expect(current()).toBeNull()
    row.generation = 2
    expect(current()?.edit).toBe(true)
    row.fingerprint = 'other'
    expect(current()).toBeNull()
    row.fingerprint = 'C'
    row.scopes = ['read']
    expect(current()?.edit).toBe(false)
    row.scopes = []
    expect(current()).toBeNull()
  })
  it('本机工程只认实际授予对应助手端的权限', () => {
    const { view } = setup()
    const get = () => projectGrant(view, { ...choice, project: local.id }, local)
    expect(get()).toEqual({ generation: 3, expiresAt: 5000, edit: false })
    const host = view.grantor
    if (!host) throw Error()
    host.peers[0].fingerprint = 'other'
    expect(get()).toBeNull()
    host.peers[0].fingerprint = peer.fingerprint
    host.grants[0].revokedAt = 1000
    expect(get()).toBeNull()
  })
})

describe('本机助手打开远程项目', () => {
  const here = { ...choice, agent: 'local', grant: '' }

  function selected() {
    const { view, project, row } = setup()
    view.grantors.push({ ...peer, id: row.peerId, fingerprint: row.fingerprint })
    const grant = () => localAgentGrant(view, here, project)
    const request = { choice: here, grant: grant() }
    expect(currentInspection(request, request)).toBe(true)
    return { view, project, row, request, grant }
  }

  beforeEach(() => vi.spyOn(Date, 'now').mockReturnValue(1000))
  afterEach(() => vi.restoreAllMocks())

  it('读权失效后即时撤下入口，重授不沿用前一次或在途的成功结果', () => {
    const { request, row, grant } = selected()
    expect(alignInspection(request, here, grant())).toBe(request)
    row.scopes = ['edit']
    expect(grant()).toBeNull()
    const stale = alignInspection(request, here, grant())
    row.scopes = ['read', 'edit']
    row.generation++
    expect(currentInspection(alignInspection(stale, here, grant()), request)).toBe(false)
    expect(currentInspection(alignInspection(request, here, grant()), request)).toBe(false)
    const checked = { choice: here, grant: grant() }
    expect(currentInspection(checked, request)).toBe(false)
    expect(currentInspection(checked, checked)).toBe(true)
    vi.mocked(Date.now).mockReturnValue(row.expiresAt)
    expect(currentInspection(checked, checked)).toBe(false)
  })

  it('同名项目只认完整标识、已确认的在线电脑和一致的指纹', () => {
    const { view, project, row, request, grant } = selected()
    expect(localAgentGrant(view, { ...here, project: remoteProjectId('other', local.id) }, project)).toBeNull()
    const host = view.grantors[1]
    host.online = false
    expect(grant()).toBeNull()
    host.online = true
    host.confirmed = false
    expect(grant()).toBeNull()
    host.confirmed = true
    host.fingerprint = 'new'
    expect(grant()).toBeNull()
    row.fingerprint = host.fingerprint
    Object.assign(project.remote ?? {}, { fingerprint: host.fingerprint })
    expect(grant()).not.toBeNull()
    expect(alignInspection(request, here, grant()).stale).toBe(true)
    Object.assign(project.remote ?? {}, { scopes: ['edit'] })
    expect(grant()).toBeNull()
  })
})
