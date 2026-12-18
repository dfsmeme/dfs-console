import { describe, expect, it } from 'vitest'
import {
  parseRemoteRef,
  RemoteReadReply,
  RemoteReadRequest,
  remoteMachineFingerprint,
  remoteMachineLabel,
  remoteRef,
} from './remote-read.ts'

describe('remote read', () => {
  it('远程引用写成 remote~机器~ID，拆回来一致；别的写法不认', () => {
    const ref = remoteRef('peer_A1', 'ast_01')
    expect(ref).toBe('remote~peer_A1~ast_01')
    expect(parseRemoteRef(ref)).toEqual({ machine: 'peer_A1', id: 'ast_01' })
    for (const bad of ['ast_01', 'remote~', 'remote~peer', 'remote~~x', 'remote~peer~'])
      expect(parseRemoteRef(bad)).toBeNull()
  })

  it('不写机器就是所有机器', () => {
    expect(RemoteReadRequest.parse({ request: { op: 'find' } })).toEqual({ machine: null, request: { op: 'find' } })
  })

  it('同名的机器在名字后带指纹，不同名的只写名字；工作台说了是否同名就照它', () => {
    const b = { machine: 'peer_B', name: 'studio', fingerprint: 'LUJE-SG8A-Y3GL-T6RG' }
    const c = { machine: 'peer_C', name: 'studio', fingerprint: 'GM7V-8XNV-G4H2-V3UU' }
    const d = { machine: 'peer_D', name: 'Studio', fingerprint: 'AAAA-BBBB-CCCC-DDDD' }
    const all = [b, c, d]
    expect(remoteMachineLabel(b, all)).toBe('studio · LUJE-SG8A-Y3GL-T6RG')
    expect(remoteMachineLabel(c, all)).toBe('studio · GM7V-8XNV-G4H2-V3UU')
    expect(remoteMachineLabel(d, all)).toBe('Studio')
    expect(remoteMachineLabel(b, [b])).toBe('studio')
    expect(remoteMachineLabel({ ...b, sameName: true })).toBe('studio · LUJE-SG8A-Y3GL-T6RG')
    expect(remoteMachineLabel({ ...b, sameName: false }, all)).toBe('studio')
    expect(remoteMachineFingerprint({ machine: 'peer_B', name: 'studio', sameName: true }, all)).toBeNull()
    expect(remoteMachineLabel({ machine: 'peer_B', name: 'studio' }, all)).toBe('studio')
  })

  it('旧工作台的回复没有指纹也照收，指纹写错的当没有', () => {
    const old = { machine: 'peer_B', name: 'studio', online: true, ok: true, error: null }
    expect(RemoteReadReply.parse({ machines: [old] }).machines[0]).toEqual(old)
    const bad = RemoteReadReply.parse({ machines: [{ ...old, fingerprint: 42, sameName: 'yes' }] }).machines[0]
    expect(bad?.fingerprint).toBeUndefined()
    expect(bad?.sameName).toBeUndefined()
    expect(bad?.machine).toBe('peer_B')
  })

  it('工作台给的读授权范围照收；旧工作台没有、写错或太多时当没有', () => {
    const old = { machine: 'peer_B', name: 'studio', online: false, ok: false, error: null }
    const scope = [{ project: 'prj_X', key: 'k1' }]
    expect(RemoteReadReply.parse({ machines: [{ ...old, scope }] }).machines[0]?.scope).toEqual(scope)
    expect(RemoteReadReply.parse({ machines: [old] }).machines[0]?.scope).toBeUndefined()
    for (const bad of [
      [{ project: '', key: 'k' }],
      'x',
      Array.from({ length: 501 }, (_, i) => ({ project: `p${i}`, key: 'k' })),
    ])
      expect(RemoteReadReply.parse({ machines: [{ ...old, scope: bad }] }).machines[0]?.scope).toBeUndefined()
  })
})
