import { describe, expect, it } from 'vitest'
import {
  approvalCommand,
  firstSentence,
  liveWork,
  mergeToolRuns,
  runSubjects,
  summarizeWork,
  toolLabel,
  unwrapShell,
  type WorkItem,
  workIssues,
} from './work-log'

const command = (text: string, status: 'running' | 'completed' | 'failed' | 'interrupted' = 'completed'): WorkItem => ({
  type: 'command',
  command: text,
  output: '',
  exitCode: null,
  status,
})
const tool = (name: string, title?: string, subject?: string): WorkItem => ({
  type: 'tool',
  name,
  ...(title ? { title } : {}),
  ...(subject ? { subject } : {}),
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

  it('双引号里由外层 shell 先展开的 $ 和反引号，不去掉外壳', () => {
    expect(unwrapShell('bash -lc "echo \\\\$(rm -rf out)"')).toBe('bash -lc "echo \\\\$(rm -rf out)"')
    expect(unwrapShell('bash -lc "echo `whoami`"')).toBe('bash -lc "echo `whoami`"')
    expect(unwrapShell('bash -lc "echo \\$HOME"')).toBe('echo $HOME')
  })

  it('批准时只去掉系统自带的 shell，别处的同名程序照原样写全', () => {
    expect(approvalCommand("/bin/bash -lc 'git status'")).toBe('git status')
    expect(approvalCommand("./tools/bash -c 'git status'")).toBe("./tools/bash -c 'git status'")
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
  it('按第一次出现的顺序写各类的次数，读和改按文件数算，工具按名字分开数', () => {
    expect(summarizeWork([tool('a/x'), tool('a/y'), command('ls'), tool('a/x'), command('pwd')])).toBe(
      'a / x 2 次，a / y，另有 2 步',
    )
    const add = tool('editor/add_asset', '把素材加进项目')
    expect(summarizeWork([...Array(20).fill(add), read('a.ts')])).toBe('把素材加进项目 20 次，读取 1 个文件')
    expect(summarizeWork([read('a.ts'), read('a.ts'), read('b.ts'), edit('a.ts')])).toBe('读取 2 个文件，修改 1 个文件')
  })

  it('最多写两类，其余写还有几步；思考不算一类', () => {
    expect(summarizeWork([thought, command('ls'), tool('a/x'), read('a.ts'), edit('b.ts'), edit('c.ts')])).toBe(
      '运行 1 条命令，a / x，另有 3 步',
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
    expect(liveWork(tool('editor/add_asset', '把素材加进项目', 'a.wav')).detail).toBe('把素材加进项目 a.wav')
    expect(liveWork(read('src/scenes/intro.tsx'))).toMatchObject({ label: '正在读取文件', detail: 'intro.tsx' })
  })
})

describe('连续同名的工具并成一行', () => {
  const add = (subject?: string) => tool('editor/add_asset', '把素材加进项目', subject)
  const shape = (items: WorkItem[]) =>
    mergeToolRuns(items, (item) => item).map((segment) =>
      segment.kind === 'step' ? segment.member.type : `run:${segment.members.length}/${segment.tools.length}`,
    )

  it('相邻同名的并起来，夹着思考不断开、思考收进去', () => {
    expect(shape([add(), add(), thought, add(), command('ls')])).toEqual(['run:4/3', 'command'])
  })

  it('夹着别的工具、命令就断开；只有一次的照旧一行', () => {
    expect(shape([add(), tool('assets/find_assets'), add(), add()])).toEqual(['tool', 'tool', 'run:2/2'])
    expect(shape([add(), command('ls'), add()])).toEqual(['tool', 'command', 'tool'])
  })

  it('并起来的后面跟着的思考不收进去', () => {
    expect(shape([add(), add(), thought, command('ls')])).toEqual(['run:2/2', 'reasoning', 'command'])
    expect(shape([add(), thought, tool('assets/find_assets')])).toEqual(['tool', 'reasoning', 'tool'])
  })

  it('写前两个对象加一共几个，没有对象的不写', () => {
    const tools = [add('a.wav'), add('b.mp4'), add('c.png')] as Extract<WorkItem, { type: 'tool' }>[]
    expect(runSubjects(tools)).toBe('a.wav、b.mp4 等 3 个')
    expect(runSubjects(tools.slice(0, 2))).toBe('a.wav、b.mp4')
    expect(runSubjects([add(), add()] as Extract<WorkItem, { type: 'tool' }>[])).toBe('')
  })
})

describe('思考的第一句', () => {
  it('去掉标记，取第一行的第一句', () => {
    expect(firstSentence('**Planning the asset additions**\n\nI will add them.')).toBe('Planning the asset additions')
    expect(firstSentence('先看素材。再加进项目。')).toBe('先看素材。')
    expect(firstSentence('Checking add_asset first. Then more')).toBe('Checking add_asset first.')
    expect(firstSentence('v1.2 is out')).toBe('v1.2 is out')
  })
})
