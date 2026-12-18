import { describe, expect, it } from 'vitest'
import { checkTask, type GrantSource, type ProjectTask, projectAccess } from './project-access.ts'

const initiator = { peerId: 'a', epoch: 'e', publicKey: 'ka', generation: 3 }
const agent = { peerId: 'b', epoch: 'e', publicKey: 'kb', generation: 5 }
const task: ProjectTask = { id: 'job', projectId: 'p', session: 's', turn: 't', initiator, agent }
const request = { projectId: 'p', session: 's', args: { turn: 't' }, generation: 5 }
const all = { generation: 5, revokedAt: null, expiresAt: 100 }
const source: GrantSource = {
  relationship: (id) => ({ publicKey: `k${id}`, epoch: 'e', confirmed: true, granteeId: id }),
  grant: (id, project) =>
    project !== 'p'
      ? null
      : id === 'a'
        ? { ...all, generation: 3, scopes: ['read', 'check'] }
        : { ...all, scopes: ['read', 'edit'] },
}

describe('项目所在机核对两端授权', () => {
  it('三台互换角色取相同交集，同机只核对实际对端，发起端无需在线', () => {
    const scopes = (first: typeof initiator | null, second: typeof initiator | null) =>
      projectAccess(source, 'p', { initiator: first, agent: second }, 'c', 10)
    expect(scopes(initiator, agent)).toEqual(['read'])
    expect(scopes(agent, initiator)).toEqual(['read'])
    expect(scopes(initiator, null)).toEqual(['read', 'check'])
    expect(scopes(null, agent)).toEqual(['read', 'edit'])
    expect(scopes(agent, agent)).toEqual(['read', 'edit'])
    expect(scopes(null, null)).toEqual(['read', 'edit', 'check', 'render'])
  })

  it('任一端的身份、项目、期限和代次不符均拒绝', () => {
    for (const role of ['agent', 'initiator'] as const) {
      for (const change of [{ generation: 4 }, { publicKey: 'fake' }, { epoch: 'old' }]) {
        expect(() => projectAccess(source, 'p', { ...task, [role]: { ...task[role], ...change } }, 'c', 5)).toThrow()
      }
    }
    expect(() => projectAccess(source, 'other', task, 'c', 5)).toThrow()
    expect(() => projectAccess(source, 'p', task, 'c', 100)).toThrow()
  })

  it('接收和继续都要求助手调用权，不能换助手、项目、会话和轮次', () => {
    const authority = { bound: () => 'job', resolve: () => task, agentAllowed: () => true }
    for (const phase of ['accept', 'continue'] as const) {
      const check = (patch = {}, peer = 'b', id = 'job') =>
        checkTask(authority, id, peer, { ...request, ...patch }, phase)
      expect(check()).toEqual(task)
      expect(() => check({}, 'a')).toThrow()
      expect(() => check({}, 'b', 'fake')).toThrow()
      for (const change of [{ generation: 3 }, { projectId: 'other' }, { session: 'other' }, { args: { turn: 'new' } }])
        expect(() => check(change)).toThrow()
      expect(() => checkTask({ ...authority, bound: () => 'other' }, 'job', 'b', request, phase)).toThrow()
      expect(() => checkTask(undefined, 'job', 'b', request, phase)).toThrow()
      expect(() => checkTask({ ...authority, agentAllowed: () => false }, 'job', 'b', request, phase)).toThrow()
    }
  })
})
