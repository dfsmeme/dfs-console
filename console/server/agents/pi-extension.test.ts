import { linkSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { tempDir, writeText } from '../testing.ts'
import { materializePiExtension, PI_EXTENSION_SOURCE } from './pi-extension.ts'
import { PI_APPROVAL_TITLE, PI_PERMISSION_ENV, PI_TOOLS_ENV } from './pi-mapping.ts'

type Fields = Record<string, unknown>
type Handler = (event: Fields, ctx: Fields) => Promise<Fields | undefined>

const KEPT = Symbol.for('dfs-console.pi')
const BUILTIN = ['read', 'grep', 'find', 'ls', 'bash', 'edit', 'write']
const MCP = ['mcp__console__delegate_task', 'mcp__storyboard__save_shots']

let root: ReturnType<typeof tempDir>
let loads = 0

beforeEach(() => {
  root = tempDir('dfs-pi-ext-')
  delete (globalThis as Record<symbol, unknown>)[KEPT]
})

afterEach(() => {
  root.remove()
  delete process.env[PI_TOOLS_ENV]
  delete process.env[PI_PERMISSION_ENV]
  delete (globalThis as Record<symbol, unknown>)[KEPT]
})

async function load(permission: string, answer: Fields | null = { decision: 'accept' }) {
  process.env[PI_TOOLS_ENV] = JSON.stringify({
    console: { url: 'http://127.0.0.1:1/agent/mcp/console', headers: { A: 'c' } },
    storyboard: { url: 'http://127.0.0.1:1/mcp', headers: { A: 'b' } },
  })
  process.env[PI_PERMISSION_ENV] = permission
  const file = materializePiExtension(join(root.dir, 'data'))
  const module = (await import(`${pathToFileURL(file).href}?load=${++loads}`)) as { default: (pi: Fields) => void }
  const registered: [string, Fields][] = []
  const asked: Fields[] = []
  let handler: Handler = async () => undefined
  module.default({
    registerMcpServer: (name: string, config: Fields) => registered.push([name, config]),
    getAllTools: () => [
      ...BUILTIN.map((name) => ({ name, sourceInfo: { source: 'builtin' } })),
      ...MCP.map((name) => ({ name, sourceInfo: { path: 'builtin:mcp', source: 'builtin' } })),
      { name: 'deploy', sourceInfo: { source: 'extension' } },
    ],
    on: (event: string, next: Handler) => {
      if (event === 'tool_call') handler = next
    },
  })
  const work = join(root.dir, 'work')
  mkdirSync(work, { recursive: true })
  const call = (toolName: string, input: Fields, cwd = work) =>
    handler(
      { toolName, toolCallId: `id-${toolName}`, input },
      {
        cwd,
        signal: undefined,
        ui: {
          input: async (title: string, placeholder: string) => {
            asked.push({ title, ...JSON.parse(placeholder) })
            return answer === null ? undefined : JSON.stringify(answer)
          },
        },
      },
    )
  return { registered, asked, call, work }
}

describe('工作台给 pi 的扩展', () => {
  it('源码是写进数据目录的同一份；内容没变就不重写', () => {
    const dir = join(root.dir, 'data')
    const file = materializePiExtension(dir)
    expect(readFileSync(file, 'utf8')).toBe(PI_EXTENSION_SOURCE)
    expect(materializePiExtension(dir)).toBe(file)
  })

  it('读到工作台和插件的工具后从环境变量里删掉，pi 跑的命令拿不到令牌；工具直接露出', async () => {
    const { registered } = await load('supervised')
    expect(process.env[PI_TOOLS_ENV]).toBeUndefined()
    expect(process.env[PI_PERMISSION_ENV]).toBeUndefined()
    expect(registered).toEqual([
      ['console', { url: 'http://127.0.0.1:1/agent/mcp/console', headers: { A: 'c' }, exposure: 'direct' }],
      ['storyboard', { url: 'http://127.0.0.1:1/mcp', headers: { A: 'b' }, exposure: 'direct' }],
    ])
  })

  it('每次询问：读和搜索、工作台和插件的工具直接放行；命令、改文件、别的扩展的工具先问', async () => {
    const { asked, call } = await load('supervised')
    expect(await call('read', { path: 'a.md' })).toBeUndefined()
    expect(await call('mcp__storyboard__save_shots', {})).toBeUndefined()
    expect(await call('mcp__console__delegate_task', { task: '粗剪' })).toBeUndefined()
    expect(asked).toEqual([])
    expect(await call('bash', { command: 'ls' })).toBeUndefined()
    expect(await call('edit', { path: 'a.md', edits: [] })).toBeUndefined()
    expect(await call('deploy', {})).toBeUndefined()
    expect(asked.map((entry) => [entry.title, entry.toolName])).toEqual([
      [PI_APPROVAL_TITLE, 'bash'],
      [PI_APPROVAL_TITLE, 'edit'],
      [PI_APPROVAL_TITLE, 'deploy'],
    ])
    expect(asked[0]).toMatchObject({ toolCallId: 'id-bash', input: { command: 'ls' } })
  })

  it('拒绝时把负责人的话交给模型；停止时结束这一轮', async () => {
    const declined = await load('supervised', { decision: 'decline', feedback: '先别跑' })
    expect(await declined.call('bash', { command: 'rm -rf out' })).toEqual({
      block: true,
      reason: 'The user declined this tool call and said:\n先别跑',
    })
    delete (globalThis as Record<symbol, unknown>)[KEPT]
    const stopped = await load('supervised', null)
    expect(await stopped.call('bash', { command: 'ls' })).toEqual({
      block: true,
      reason: 'The user stopped this turn.',
      terminate: true,
    })
  })

  it('自动接受文件修改：只放行工作区里的普通文件；链接到外面、硬链接、工作区外的都先问', async () => {
    const { asked, call, work } = await load('auto-accept-edits')
    writeText(join(work, 'script.md'), '剧本')
    writeText(join(root.dir, 'outside.md'), '外面')
    symlinkSync(join(root.dir, 'outside.md'), join(work, 'link.md'))
    symlinkSync(root.dir, join(work, 'escape'))
    linkSync(join(root.dir, 'outside.md'), join(work, 'hard.md'))
    symlinkSync(join(root.dir, 'missing.md'), join(work, 'dangling.md'))
    const edits = [
      ['edit', 'script.md'],
      ['edit', '@script.md'],
      ['write', 'scenes/03/notes.md'],
      ['edit', 'missing.md'],
      ['edit', '../outside.md'],
      ['edit', 'link.md'],
      ['write', 'escape/new.md'],
      ['edit', 'hard.md'],
      ['write', 'dangling.md'],
      ['write', join(root.dir, 'elsewhere.md')],
    ] as const
    for (const [tool, path] of edits) await call(tool, { path })
    expect(asked.map((entry) => (entry.input as Fields).path)).toEqual([
      'missing.md',
      '../outside.md',
      'link.md',
      'escape/new.md',
      'hard.md',
      'dangling.md',
      join(root.dir, 'elsewhere.md'),
    ])
    expect(await call('bash', { command: 'ls' })).toBeUndefined()
    expect(asked.at(-1)?.toolName).toBe('bash')
  })

  it('全部放行：什么都不问', async () => {
    const { asked, call } = await load('full-access')
    await call('bash', { command: 'ls' })
    await call('write', { path: '/etc/x' })
    await call('deploy', {})
    expect(asked).toEqual([])
  })

  it('同一进程里重新加载扩展（/reload）时沿用第一次读到的设置', async () => {
    await load('full-access')
    const again = await load('supervised')
    await again.call('bash', { command: 'ls' })
    expect(again.asked).toEqual([])
  })
})
