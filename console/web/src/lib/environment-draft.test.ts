import { describe, expect, it } from 'vitest'
import type { ProviderEnvironmentVariable } from '../../../shared/api'
import { EnvironmentDraft, type StoredVariable, VariablesOutdated } from './environment-draft'

const plain = (name: string, value: string) => ({ name, value, sensitive: false })
const secret = (name: string, value: string) => ({ name, value, sensitive: true })

function workbench(initial: ProviderEnvironmentVariable[]) {
  let writes = 0
  let stored: StoredVariable[] = []
  const secrets = new Map<string, string>()
  const write = (value: ProviderEnvironmentVariable[], attempt: string | null = null) => {
    const before = new Map(stored.map(({ revision, savedBy }) => [revision, savedBy]))
    stored = value.map((variable) => {
      const kept = stored.find((other) => other.name === variable.name && other.sensitive)
      if (variable.sensitive && !variable.value && !kept) throw new Error('需填写值')
      if (variable.sensitive && variable.value) secrets.set(variable.name, variable.value)
      const written = variable.value ? `${variable.name}#${++writes}` : (kept?.revision ?? '')
      const revision = variable.sensitive ? written : `${variable.name}=${variable.value}`
      const { value: shownValue, ...rest } = variable
      const savedBy = before.has(revision) ? (before.get(revision) ?? null) : attempt
      return { ...(variable.sensitive ? rest : { ...rest, value: shownValue }), revision, savedBy }
    })
  }
  write(initial)
  const network = { down: false, loseReply: false, before: () => {} }
  const saved: ProviderEnvironmentVariable[][] = []
  const client = () =>
    new EnvironmentDraft(stored, async (value, revisions, attempt) => {
      await Promise.resolve()
      if (network.down) throw new Error('连不上')
      const { before } = network
      network.before = () => {}
      before()
      if (JSON.stringify(revisions) !== JSON.stringify(stored.map((variable) => variable.revision)))
        throw new VariablesOutdated('已在别处修改', stored)
      write(value, attempt)
      saved.push(value)
      if (network.loseReply) throw new Error('连不上')
      return stored
    })
  return {
    client,
    write,
    network,
    saved,
    stored: () => stored,
    names: () => stored.map((variable) => variable.name),
    value: (name: string) => secrets.get(name) ?? stored.find((variable) => variable.name === name)?.value,
  }
}

const idOf = (draft: EnvironmentDraft, name: string) => draft.view().rows.find((row) => row.name === name)?.id ?? ''
const shown = (draft: EnvironmentDraft) => draft.view().rows.map(({ name, value }) => [name, value])

async function addVariable(draft: EnvironmentDraft, name: string, value: string, sensitive = true) {
  draft.add()
  const id = draft.view().rows.at(-1)?.id ?? ''
  draft.update(id, { name, sensitive })
  draft.update(id, { value })
  await draft.settled
}

describe('两个页面同时改环境变量', () => {
  it('改不同的键，都留下', async () => {
    const bench = workbench([plain('A', '1'), plain('B', '1'), secret('S', 'one')])
    const [first, second] = [bench.client(), bench.client()]
    first.update(idOf(first, 'A'), { value: 'first' })
    second.update(idOf(second, 'B'), { value: 'second' })
    await Promise.all([first.settled, second.settled])
    await Promise.all([addVariable(first, 'C', 'c'), addVariable(second, 'D', 'd', false)])
    expect(['A', 'B', 'S', 'C', 'D'].map(bench.value)).toEqual(['first', 'second', 'one', 'c', 'd'])
    expect(second.view()).toMatchObject({ changed: [], deleted: [], failure: null })
  })

  it('一边删掉的，另一边改别的键时不带回来', async () => {
    const bench = workbench([plain('A', '1'), secret('S', 'one')])
    const [first, second] = [bench.client(), bench.client()]
    first.remove(idOf(first, 'S'))
    await first.settled
    second.update(idOf(second, 'A'), { value: '2' })
    await second.settled
    expect(bench.names()).toEqual(['A'])
    expect(shown(second)).toEqual([['A', '2']])
  })

  it.each([
    ['明文', plain('A', '1')],
    ['敏感值', secret('A', '1')],
  ])('同一个键：后存的不覆盖，草稿留着；重试才覆盖（%s）', async (_, variable) => {
    const bench = workbench([variable, plain('B', '1')])
    const [first, second] = [bench.client(), bench.client()]
    first.update(idOf(first, 'A'), { value: 'first' })
    await first.settled
    second.update(idOf(second, 'A'), { value: 'second' })
    second.update(idOf(second, 'B'), { value: '2' })
    await second.settled
    expect(bench.value('A')).toBe('first')
    expect(bench.value('B')).toBe('2')
    expect(second.view()).toMatchObject({ changed: ['A'], deleted: [] })
    expect(shown(second)).toContainEqual(['A', 'second'])
    second.retry()
    await second.settled
    expect(bench.value('A')).toBe('second')
    expect(second.view().changed).toEqual([])
  })

  it('同一个键：采用已存内容就丢掉草稿，不再保存', async () => {
    const bench = workbench([plain('A', '1')])
    const second = bench.client()
    bench.write([plain('A', 'first')])
    second.update(idOf(second, 'A'), { value: 'second' })
    await second.settled
    second.takeStored()
    await second.settled
    expect(shown(second)).toEqual([['A', 'first']])
    expect(bench.saved).toEqual([])
  })

  it('两边新加同名变量，后存的提示冲突', async () => {
    const bench = workbench([])
    const [first, second] = [bench.client(), bench.client()]
    await addVariable(first, 'A', 'first')
    await addVariable(second, 'A', 'second')
    expect(bench.value('A')).toBe('first')
    expect(second.view()).toMatchObject({ changed: ['A'] })
    expect(second.view().rows).toHaveLength(1)
    second.retry()
    await second.settled
    expect(bench.value('A')).toBe('second')
    expect(bench.names()).toEqual(['A'])
  })

  it('改的变量已在别处删掉：草稿留着，重试才重新添加', async () => {
    const bench = workbench([plain('A', '1'), plain('B', '1')])
    const second = bench.client()
    bench.write([plain('B', '1')])
    second.update(idOf(second, 'A'), { value: 'mine' })
    await second.settled
    expect(bench.names()).toEqual(['B'])
    expect(second.view()).toMatchObject({ changed: [], deleted: ['A'] })
    second.retry()
    await second.settled
    expect(bench.value('A')).toBe('mine')
  })

  it('要删的变量已在别处改过：不删，显示最新内容', async () => {
    const bench = workbench([plain('A', '1')])
    const second = bench.client()
    bench.write([plain('A', 'first')])
    second.remove(idOf(second, 'A'))
    await second.settled
    expect(bench.value('A')).toBe('first')
    expect(second.view()).toMatchObject({ undeleted: ['A'], failure: null })
    expect(shown(second)).toEqual([['A', 'first']])
  })

  it('改名撞上别处新加的同名变量：不覆盖，重试后只剩这一个', async () => {
    const bench = workbench([plain('A', '1')])
    const second = bench.client()
    bench.write([plain('A', '1'), plain('B', 'first')])
    second.update(idOf(second, 'A'), { name: 'B' })
    await second.settled
    expect(bench.names()).toEqual(['A', 'B'])
    expect(second.view().rows).toHaveLength(1)
    second.retry()
    await second.settled
    expect(bench.names()).toEqual(['B'])
    expect(bench.value('B')).toBe('1')
  })

  it('正在填的一行先不换成别处的内容，存时提示冲突；没改就离开则换成最新的', async () => {
    const bench = workbench([plain('A', '1')])
    const second = bench.client()
    second.hold(idOf(second, 'A'))
    bench.write([plain('A', 'first')])
    second.absorb(bench.stored())
    expect(shown(second)).toEqual([['A', '1']])
    second.update(idOf(second, 'A'), { value: 'second' })
    await second.settled
    expect(bench.value('A')).toBe('first')
    expect(second.view().changed).toEqual(['A'])
    second.update(idOf(second, 'A'), { value: '1' })
    second.hold(null)
    expect(shown(second)).toEqual([['A', 'first']])
  })
})

describe('没存成和保存途中的改动', () => {
  it('断线时草稿和删除都留着，重试一起存；断线期间别处的改动不受影响', async () => {
    const bench = workbench([plain('A', '1'), plain('B', '1'), plain('C', '1')])
    const draft = bench.client()
    bench.network.down = true
    draft.update(idOf(draft, 'A'), { value: 'mine' })
    draft.remove(idOf(draft, 'B'))
    await draft.settled
    expect(draft.view().failure).toBe('连不上')
    expect(shown(draft)).toEqual([
      ['A', 'mine'],
      ['C', '1'],
    ])
    bench.write([plain('A', '1'), plain('B', '1'), plain('C', 'other'), plain('D', '1')])
    bench.network.down = false
    draft.retry()
    await draft.settled
    expect(['A', 'B', 'C', 'D'].map(bench.value)).toEqual(['mine', undefined, 'other', '1'])
    expect(draft.view().failure).toBeNull()
  })

  it('已存下但没收到回应，工作台又重启过：明文读到同样的内容就不再提示', async () => {
    const bench = workbench([plain('A', '1')])
    const draft = bench.client()
    bench.network.loseReply = true
    draft.update(idOf(draft, 'A'), { value: 'mine' })
    await draft.settled
    expect(draft.view().failure).toBe('连不上')
    draft.absorb(bench.stored().map((variable) => ({ ...variable, savedBy: null })))
    expect(draft.view()).toMatchObject({ failure: null, changed: [] })
  })

  it.each([
    ['新加的', []],
    ['换掉的', [secret('S', 'one')]],
  ])('敏感值已存下但没收到回应：认得出是自己存的，不提示冲突，草稿不留在页面上（%s）', async (_, initial) => {
    const bench = workbench(initial)
    const draft = bench.client()
    bench.network.loseReply = true
    draft.put({ name: 'S', sensitive: true }, 'mine', bench.stored()[0]?.revision ?? null)
    await draft.settled
    expect(draft.view().failure).toBe('连不上')
    draft.absorb(bench.stored())
    expect(draft.view()).toMatchObject({ failure: null, changed: [] })
    expect(shown(draft)).toEqual([['S', '']])
  })

  it('没收到回应后又改了这一项：接着存新填的，不提示冲突', async () => {
    const bench = workbench([secret('S', 'one')])
    const draft = bench.client()
    bench.network.loseReply = true
    draft.update(idOf(draft, 'S'), { value: 'two' })
    await draft.settled
    bench.network.loseReply = false
    draft.update(idOf(draft, 'S'), { value: 'three' })
    await draft.settled
    expect(bench.value('S')).toBe('three')
    expect(draft.view()).toMatchObject({ failure: null, changed: [] })
  })

  it('没收到回应、随后又被别处改了：照旧提示冲突，草稿留着', async () => {
    const bench = workbench([secret('S', 'one')])
    const draft = bench.client()
    bench.network.loseReply = true
    draft.update(idOf(draft, 'S'), { value: 'mine' })
    await draft.settled
    bench.write([secret('S', 'other')])
    draft.absorb(bench.stored())
    expect(draft.view().changed).toEqual(['S'])
    expect(shown(draft)).toEqual([['S', 'mine']])
  })

  it('保存途中又删掉刚加的变量，存完接着删', async () => {
    const bench = workbench([])
    const draft = bench.client()
    draft.add()
    const id = draft.view().rows[0]?.id ?? ''
    draft.update(id, { name: 'A', value: 'x' })
    await Promise.resolve()
    draft.remove(id)
    await draft.settled
    expect(bench.saved).toHaveLength(2)
    expect(bench.names()).toEqual([])
  })

  it('核对后、存下前又被别处改了，按最新的重新合并', async () => {
    const bench = workbench([plain('A', '1')])
    const draft = bench.client()
    bench.network.before = () => bench.write([plain('A', '1'), plain('B', 'other')])
    draft.update(idOf(draft, 'A'), { value: 'mine' })
    await draft.settled
    expect(['A', 'B'].map(bench.value)).toEqual(['mine', 'other'])
  })

  it('敏感值存下后不留在页面上；名字不合格时不存', async () => {
    const bench = workbench([])
    const draft = bench.client()
    await addVariable(draft, 'S', 'fake')
    expect(shown(draft)).toEqual([['S', '']])
    await addVariable(draft, '1BAD', 'x')
    expect(draft.view().badName).toBe(true)
    expect(bench.names()).toEqual(['S'])
  })
})

describe('按名字填的固定几项（Claude 的登录配置）', () => {
  const region = { name: 'REGION', sensitive: false }
  const key = { name: 'KEY', sensitive: true }

  it('两个页面填不同的项都留下；清空就删掉这一项，敏感的留空不算改', async () => {
    const bench = workbench([])
    const [first, second] = [bench.client(), bench.client()]
    first.put(key, 'fake', null)
    second.put(region, 'east', null)
    await Promise.all([first.settled, second.settled])
    expect(['KEY', 'REGION'].map(bench.value)).toEqual(['fake', 'east'])
    second.put(region, '', bench.stored().find(({ name }) => name === 'REGION')?.revision ?? null)
    second.put(key, '', null)
    await second.settled
    expect(bench.names()).toEqual(['KEY'])
  })

  it.each([
    ['已有的', [plain('REGION', 'old')], [plain('REGION', 'other')], { changed: ['REGION'], deleted: [] }],
    ['还没有的', [], [plain('REGION', 'other')], { changed: ['REGION'], deleted: [] }],
    ['被删掉的', [plain('REGION', 'old')], [], { changed: [], deleted: ['REGION'] }],
  ])('填的时候别处动了同一项：不覆盖，草稿留着，重试才存（%s）', async (_, before, after, conflict) => {
    const bench = workbench(before)
    const draft = bench.client()
    const seen = bench.stored()[0]?.revision ?? null
    bench.write(after)
    draft.absorb(bench.stored())
    draft.put(region, 'mine', seen)
    await draft.settled
    expect(draft.view()).toMatchObject(conflict)
    expect(shown(draft)).toEqual([['REGION', 'mine']])
    expect(bench.value('REGION')).toBe(after[0]?.value)
    draft.retry()
    await draft.settled
    expect(bench.value('REGION')).toBe('mine')
    expect(draft.view()).toMatchObject({ changed: [], deleted: [] })
  })

  it('清空的时候别处改了同一项：不删，写明没删', async () => {
    const bench = workbench([plain('REGION', 'old')])
    const draft = bench.client()
    const seen = bench.stored()[0]?.revision ?? null
    bench.write([plain('REGION', 'other')])
    draft.absorb(bench.stored())
    expect(draft.put(region, '', seen)).toBe(false)
    await draft.settled
    expect(bench.value('REGION')).toBe('other')
    expect(draft.view().undeleted).toEqual(['REGION'])
  })
})
