import { describe, expect, it } from 'vitest'
import { liveWork, summarizeWork, toolLabel, unwrapShell, type WorkItem, workIssues } from './work-log'

const command = (text: string, status: 'running' | 'completed' | 'failed' | 'interrupted' = 'completed'): WorkItem => ({
  type: 'command',
  command: text,
  output: '',
  exitCode: null,
  status,
})
const tool = (name: string, title?: string): WorkItem => ({
  type: 'tool',
  name,
  ...(title ? { title } : {}),
  input: '',
  output: '',
  status: 'completed',
})
const read = (target: string): WorkItem => ({ type: 'file_read', tool: 'Read', target, status: 'completed' })
const edit = (path: string): WorkItem => ({
  type: 'file_change',
  changes: [{ kind: 'update', path, diff: '' }],
  status: 'completed',
})
const thought: WorkItem = { type: 'reasoning', text: '想一想', streaming: false }

describe('去掉命令的 shell 外壳', () => {
  it('双引号：去掉 /bin/bash -lc 和引号，还原转义', () => {
    expect(unwrapShell('/bin/bash -lc "ls -a; which whisper"')).toBe('ls -a; which whisper')
    expect(unwrapShell('/bin/zsh -lc "echo \\"hi\\" \\$HOME"')).toBe('echo "hi" $HOME')
    expect(unwrapShell('/bin/bash -lc ls')).toBe('ls')
  })

  it("单引号：去掉 bash -c 和引号，'\\'' 还原成单引号", () => {
    expect(unwrapShell("bash -c 'git status'")).toBe('git status')
    expect(unwrapShell("bash -lc 'echo '\\''a'\\'''")).toBe("echo 'a'")
  })

  it('不是整条包着的、引号没配对的，原样保留', () => {
    expect(unwrapShell('ls -la')).toBe('ls -la')
    expect(unwrapShell('bash -lc "a" && echo "b"')).toBe('bash -lc "a" && echo "b"')
    expect(unwrapShell("bash -c 'a' 'b'")).toBe("bash -c 'a' 'b'")
  })
})

describe('工具的名字', () => {
  it('有中文名用中文名，没有就把服务和工具分开、下划线换空格', () => {
    expect(toolLabel(tool('assets/find_assets', '找素材') as Extract<WorkItem, { type: 'tool' }>)).toBe('找素材')
    expect(toolLabel(tool('assets/find_assets') as Extract<WorkItem, { type: 'tool' }>)).toBe('assets / find assets')
    expect(toolLabel(tool('webSearch') as Extract<WorkItem, { type: 'tool' }>)).toBe('webSearch')
  })
})

describe('一段工作记录的总结', () => {
  it('按第一次出现的顺序写各类的次数，读和改按文件数算', () => {
    expect(summarizeWork([tool('a/x'), tool('a/y'), command('ls'), tool('a/x'), command('pwd')])).toBe(
      '调用 3 次工具，运行 2 条命令',
    )
    expect(summarizeWork([read('a.ts'), read('a.ts'), read('b.ts'), edit('a.ts')])).toBe('读取 2 个文件，修改 1 个文件')
  })

  it('最多写两类，其余写还有几步；思考不算一类', () => {
    expect(summarizeWork([thought, command('ls'), tool('a/x'), read('a.ts'), edit('b.ts'), edit('c.ts')])).toBe(
      '运行 1 条命令，调用 1 次工具，另有 3 步',
    )
    expect(summarizeWork([thought, thought])).toBe('思考')
  })

  it('失败和停了的分开数，都没有时为空', () => {
    expect(workIssues([command('a', 'failed'), command('b', 'failed'), command('c')])).toBe('其中 2 步失败')
    expect(workIssues([command('a', 'failed'), command('b', 'interrupted')])).toBe('其中 1 步失败，1 步已停止')
    expect(workIssues([command('a'), thought])).toBe('')
  })
})

describe('正在进行的那一段', () => {
  it('写最新一步在做什么', () => {
    expect(liveWork(command('/bin/bash -lc "ffmpeg -i a.wav\nexit"', 'running'))).toEqual({
      label: '正在运行命令',
      detail: 'ffmpeg -i a.wav',
      code: true,
    })
    expect(liveWork(tool('assets/find_assets', '找素材'))).toEqual({
      label: '正在调用工具',
      detail: '找素材',
      code: false,
    })
    expect(liveWork(read('src/scenes/intro.tsx'))).toMatchObject({ label: '正在读取文件', detail: 'intro.tsx' })
  })
})
