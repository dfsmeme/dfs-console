import { describe, expect, it } from 'vitest'
import type { RemoteProjectStatus, RemoteProjectView } from '../../shared/api.ts'
import { MachinesRead } from './machines-read.ts'

const B = { peerId: 'peer_B', peerName: 'syn-remote', fingerprint: 'LUJE-SG8A-Y3GL-T6RG' }
const C = { peerId: 'peer_C', peerName: 'syn-remote', fingerprint: 'GM7V-8XNV-G4H2-V3UU' }
const D = { peerId: 'peer_D', peerName: 'studio', fingerprint: 'AAAA-BBBB-CCCC-DDDD' }

function view(
  peer: typeof B,
  projectId: string,
  status: RemoteProjectStatus,
  scopes: RemoteProjectView['scopes'] = ['read'],
): RemoteProjectView {
  return {
    ...peer,
    generation: 1,
    projectId,
    name: projectId,
    title: null,
    engine: null,
    scopes,
    expiresAt: 0,
    status,
    limited: null,
  }
}

function reader(projects: () => RemoteProjectView[]) {
  const calls: string[] = []
  const machines = new MachinesRead({
    projects,
    callMachine: async (machine: string) => {
      calls.push(machine)
      return { from: machine }
    },
  } as unknown as ConstructorParameters<typeof MachinesRead>[0])
  return { machines, calls }
}

describe('按机器读：同名的机器带指纹分开', () => {
  it('两台同名各回各的指纹并标同名，不同名的不标；只问到的那台也照全部的名字判断', async () => {
    const { machines, calls } = reader(() => [view(B, 'p', 'online'), view(C, 'q', 'online'), view(D, 'r', 'online')])
    const all = await machines.read('assets', { machine: null, request: {} })
    expect(
      all.machines.map(({ machine, name, fingerprint, sameName, result }) => ({
        machine,
        name,
        fingerprint,
        sameName,
        result,
      })),
    ).toEqual([
      { machine: 'peer_B', name: 'syn-remote', fingerprint: B.fingerprint, sameName: true, result: { from: 'peer_B' } },
      { machine: 'peer_C', name: 'syn-remote', fingerprint: C.fingerprint, sameName: true, result: { from: 'peer_C' } },
      { machine: 'peer_D', name: 'studio', fingerprint: D.fingerprint, sameName: false, result: { from: 'peer_D' } },
    ])
    const one = await machines.read('assets', { machine: 'peer_C', request: {} })
    expect(one.machines).toHaveLength(1)
    expect(one.machines[0]).toMatchObject({ machine: 'peer_C', fingerprint: C.fingerprint, sameName: true })
    expect(calls).toEqual(['peer_B', 'peer_C', 'peer_D', 'peer_C'])
  })

  it('掉线的一台照列、连不上的话带指纹；另一台照常读', async () => {
    const { machines, calls } = reader(() => [view(B, 'p', 'offline'), view(C, 'q', 'online')])
    const reply = await machines.read('assets', { machine: null, request: {} })
    expect(reply.machines[0]).toMatchObject({
      machine: 'peer_B',
      online: false,
      ok: false,
      sameName: true,
      error: `无法连接 syn-remote · ${B.fingerprint}`,
    })
    expect(reply.machines[1]).toMatchObject({ machine: 'peer_C', online: true, ok: true, sameName: true })
    expect(calls).toEqual(['peer_C'])
  })

  it('改名后不再同名就不标；收回读、未核对的不算进同名，也不列', async () => {
    let projects = [view(B, 'p', 'online'), view(C, 'q', 'online')]
    const { machines } = reader(() => projects)
    projects = [view(B, 'p', 'online'), view({ ...C, peerName: 'renamed' }, 'q', 'online')]
    expect(machines.machines().map(({ name, sameName }) => [name, sameName])).toEqual([
      ['syn-remote', false],
      ['renamed', false],
    ])
    projects = [view(B, 'p', 'online'), view(C, 'q', 'revoked'), view(C, 'q2', 'online', ['edit'])]
    expect(machines.machines()).toEqual([
      { machine: 'peer_B', name: 'syn-remote', fingerprint: B.fingerprint, online: true, sameName: false },
    ])
    projects = [view(B, 'p', 'online'), view(C, 'q', 'unconfirmed')]
    expect(machines.machines().map(({ machine, sameName }) => [machine, sameName])).toEqual([['peer_B', false]])
  })

  it('每台的回复带上它此刻已知的读授权范围，取回复回来之后的；没有这项的旧接法不带', async () => {
    let keys: Record<string, { project: string; key: string }[]> = { peer_B: [{ project: 'p', key: 'k1' }] }
    const machines = new MachinesRead({
      projects: () => [view(B, 'p', 'online'), view(C, 'q', 'offline')],
      readScope: (peerId: string) => keys[peerId] ?? [],
      callMachine: async () => {
        keys = { peer_B: [], peer_C: [{ project: 'q', key: 'k2' }] }
        return { from: 'late' }
      },
    } as unknown as ConstructorParameters<typeof MachinesRead>[0])
    const reply = await machines.read('assets', { machine: null, request: {} })
    expect(reply.machines.map(({ machine, scope }) => [machine, scope])).toEqual([
      ['peer_B', []],
      ['peer_C', [{ project: 'q', key: 'k2' }]],
    ])
    const { machines: old } = reader(() => [view(B, 'p', 'online')])
    expect((await old.read('assets', { machine: null, request: {} })).machines[0]).not.toHaveProperty('scope')
  })
})
