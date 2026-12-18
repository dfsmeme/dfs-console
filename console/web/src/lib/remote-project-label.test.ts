import { expect, it } from 'vitest'
import type { RemoteProjectRef } from '../../../shared/api'
import { remoteMachineName, remoteProjectLabel, remoteProjectName } from './remote-project-label'

const machine = 'Digital Production Studio / Editing · East'
const title = 'Demo / 01 · East'
const first = 'BEEF-FACE-DA7A-2222'
const second = 'BEEF-FACE-DA7A-3333'
const remote: RemoteProjectRef = { machine, status: 'online', scopes: ['read'] }

it('只去掉清单中完整匹配的前后缀，保留名字和标题内的分隔符', () => {
  for (const fingerprint of [first, second]) {
    const ref = { ...remote, machine: `${machine} · ${fingerprint}`, fingerprint }
    expect(remoteMachineName(ref)).toBe(machine)
    expect(remoteProjectName(`${ref.machine} / ${title}`, ref)).toBe(title)
    expect(remoteProjectName(title, ref)).toBe(title)
  }
})

it('旧清单、单台和末组不同的名字照原文显示', () => {
  expect(remoteMachineName(remote)).toBe(machine)
  expect(remoteMachineName({ ...remote, fingerprint: first })).toBe(machine)
  const other = `${machine} · ${second}`
  expect(remoteMachineName({ ...remote, machine: other, fingerprint: first })).toBe(other)
  expect(remoteProjectName(`${other} / ${title}`, remote)).toBe(`${other} / ${title}`)
})

it('选择框只补缺少的电脑指纹，不删自取名称和标题里的指纹', () => {
  const label = `${machine} / ${title}`
  expect(remoteProjectLabel(label, remote)).toBe(label)
  for (const fingerprint of [first, second]) {
    const named = { ...remote, fingerprint }
    expect(remoteProjectLabel(label, named)).toBe(`${label} · ${fingerprint}`)
    const same = { ...named, machine: `${machine} · ${fingerprint}` }
    const full = `${same.machine} / ${title} · ${fingerprint}`
    expect(remoteProjectLabel(full, same)).toBe(full)
    expect(remoteProjectLabel(title, same)).toBe(`${title} · ${fingerprint}`)
  }
})
