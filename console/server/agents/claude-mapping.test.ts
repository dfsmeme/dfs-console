import { readFileSync } from 'node:fs'
import type { SDKMessage, SDKResultMessage } from '@anthropic-ai/claude-agent-sdk'
import { describe, expect, it } from 'vitest'
import type { ThreadItem } from '../../shared/api.ts'
import { CLAUDE_SUBSCRIPTION } from '../../shared/edition.ts'
import { claudeAuthenticated, claudeResultBelongsToTurn, claudeTurnOutcome } from './claude.ts'
import {
  ClaudeTurnMapper,
  classifyClaudeTool,
  claudeApprovalRequest,
  claudePermissionResult,
  claudePlanSteps,
  claudeQuestionAnswers,
  claudeToolImages,
  claudeToolItem,
  displayToolName,
  isMcpToolOf,
} from './claude-mapping.ts'
import type { ToolImageData } from './types.ts'

const fixture = JSON.parse(
  readFileSync(new URL('../test-fixtures/agents/claude-turn.json', import.meta.url), 'utf8'),
) as SDKMessage[]

function replay(messages: SDKMessage[]) {
  const writes: { itemId: string; item: ThreadItem; streaming: boolean }[] = []
  const mapper = new ClaudeTurnMapper(
    { item: (itemId, item, streaming = false) => writes.push({ itemId, item, streaming }), image: () => null },
    'turn_1',
  )
  for (const message of messages) mapper.handle(message)
  const final = new Map<string, ThreadItem>()
  for (const write of writes) final.set(write.itemId, write.item)
  return { writes, final, mapper }
}

describe('Claude 消息映射（录下来的一轮）', () => {
  it('工具调用按名字分成命令、读文件、改文件，结果回来后标成完成', () => {
    const { final } = replay(fixture)
    const items = [...final.values()]
    const command = items.find((item) => item.type === 'command')
    expect(command).toMatchObject({ type: 'command', command: 'echo hello > notes.txt', status: 'completed' })
    const read = items.find((item) => item.type === 'file_read')
    expect(read).toMatchObject({ tool: 'Read', target: '/work/video/notes.txt', status: 'completed' })
    const change = items.find((item) => item.type === 'file_change')
    expect(change).toMatchObject({
      status: 'completed',
      changes: [{ path: '/work/video/notes.txt', kind: 'update', diff: '-hello\n+hi' }],
    })
  })

  it('回复文字先流式更新，块结束时给出全文，快照不重复写', () => {
    const { writes, final } = replay(fixture)
    const texts = writes.filter((write) => write.item.type === 'assistant')
    let shown = ''
    const grown = fixture.flatMap((message) => {
      if (message.type !== 'stream_event' || message.event.type !== 'content_block_delta') return []
      const { delta } = message.event
      if (delta.type !== 'text_delta') return []
      shown += delta.text
      return [shown]
    })
    expect(grown.length).toBeGreaterThan(1)
    expect(
      texts.flatMap(({ item, streaming }) => (streaming && item.type === 'assistant' && item.text ? [item.text] : [])),
    ).toEqual(grown)
    const finals = texts.filter((write) => !write.streaming)
    expect(finals).toHaveLength(1)
    const reply = [...final.values()].find((item) => item.type === 'assistant')
    const snapshot = fixture.find(
      (message) => message.type === 'assistant' && message.message.content.some((block) => block.type === 'text'),
    )
    const snapshotText = snapshot?.type === 'assistant' ? (snapshot.message.content[0] as { text: string }).text : ''
    expect(reply).toEqual({ type: 'assistant', text: snapshotText, streaming: false })
  })

  it('改文件失败时留下工具报的原因，和想改成什么一起显示', () => {
    const toolUse = fixture.find(
      (message) =>
        message.type === 'assistant' &&
        message.message.content.some((block) => block.type === 'tool_use' && block.name === 'Edit'),
    )
    const edit =
      toolUse?.type === 'assistant'
        ? (toolUse.message.content.find((block) => block.type === 'tool_use' && block.name === 'Edit') as {
            id: string
          })
        : null
    const failed = fixture.map((message) => {
      if (message.type !== 'user' || !Array.isArray(message.message.content)) return message
      const content = message.message.content.map((block) =>
        typeof block === 'object' && block.type === 'tool_result' && block.tool_use_id === edit?.id
          ? {
              ...block,
              is_error: true,
              content: '<tool_use_error>String to replace not found in file.\nString: hello</tool_use_error>',
            }
          : block,
      )
      return { ...message, message: { ...message.message, content }, tool_use_result: undefined }
    })
    const { final } = replay(failed as SDKMessage[])
    const change = [...final.values()].find((item) => item.type === 'file_change')
    expect(change).toMatchObject({
      status: 'failed',
      error: 'String to replace not found in file.\nString: hello',
      changes: [{ path: '/work/video/notes.txt', kind: 'update', diff: '-hello\n+hi' }],
    })
  })

  it('空的思考块不显示', () => {
    const { final } = replay(fixture)
    expect([...final.values()].some((item) => item.type === 'reasoning')).toBe(false)
  })

  it('一轮被停止时，还在跑的工具标成停了，流式文字收尾；出错结束的标成失败', () => {
    const cut = fixture.findIndex((message) => message.type === 'user')
    const stopped = replay(fixture.slice(0, cut))
    stopped.mapper.finish('interrupted')
    const command = stopped.writes.filter((write) => write.item.type === 'command').at(-1)
    expect(command?.item).toMatchObject({ status: 'interrupted' })
    const broken = replay(fixture.slice(0, cut))
    broken.mapper.finish('failed')
    expect(broken.writes.filter((write) => write.item.type === 'command').at(-1)?.item).toMatchObject({
      status: 'failed',
    })
  })

  it('子代理的消息不进主会话', () => {
    const nested = fixture.map((message) =>
      message.type === 'stream_event' || message.type === 'assistant'
        ? { ...message, parent_tool_use_id: 'toolu_parent' }
        : message,
    )
    const { final } = replay(nested as SDKMessage[])
    expect([...final.values()].filter((item) => item.type === 'assistant')).toHaveLength(0)
  })

  it('result 只结束自己这一轮', () => {
    const result = fixture.find((message) => message.type === 'result') as SDKResultMessage
    const uuid = result.user_message_uuid as string
    expect(claudeResultBelongsToTurn(result, uuid)).toBe(true)
    expect(claudeResultBelongsToTurn(result, 'another-prompt')).toBe(false)
    expect(claudeTurnOutcome(result, false)).toEqual({ status: 'completed' })
    expect(claudeTurnOutcome(result, true)).toEqual({ status: 'interrupted', reason: null })
    const failed = {
      ...result,
      subtype: 'error_during_execution',
      is_error: true,
      errors: ['boom'],
    } as SDKResultMessage
    expect(claudeTurnOutcome(failed, false)).toMatchObject({
      status: 'failed',
      error: 'boom',
      failure: { kind: 'unknown' },
    })
  })
})

describe('Claude 工具分类', () => {
  it.each([
    ['Bash', 'command'],
    ['Edit', 'file_change'],
    ['Write', 'file_change'],
    ['MultiEdit', 'file_change'],
    ['NotebookEdit', 'file_change'],
    ['Read', 'file_read'],
    ['Grep', 'file_read'],
    ['Glob', 'file_read'],
    ['TodoWrite', 'plan'],
    ['WebFetch', 'tool'],
    ['mcp__editor__grab_frame', 'tool'],
  ])('%s → %s', (name, kind) => {
    expect(classifyClaudeTool(name)).toBe(kind)
  })

  it('TodoWrite 变成计划', () => {
    const input = {
      todos: [
        { content: '改标注', status: 'completed', activeForm: '正在改标注' },
        { content: '跑类型检查', status: 'in_progress', activeForm: '正在跑类型检查' },
        { content: '截图', status: 'pending', activeForm: '正在截图' },
      ],
    }
    expect(claudePlanSteps(input)).toEqual([
      { text: '改标注', status: 'completed' },
      { text: '跑类型检查', status: 'in_progress' },
      { text: '截图', status: 'pending' },
    ])
    expect(claudeToolItem('TodoWrite', input)).toMatchObject({ type: 'plan', explanation: null })
  })

  it('Write 和 MultiEdit 也给出改动', () => {
    expect(claudeToolItem('Write', { file_path: '/a.ts', content: 'x\ny' })).toMatchObject({
      changes: [{ path: '/a.ts', diff: '+x\n+y' }],
    })
    expect(
      claudeToolItem('MultiEdit', {
        file_path: '/a.ts',
        edits: [
          { old_string: 'a', new_string: 'b' },
          { old_string: 'c', new_string: 'd' },
        ],
      }),
    ).toMatchObject({ changes: [{ diff: '-a\n+b\n-c\n+d' }] })
  })
})

describe('Claude 批准', () => {
  it('命令写出全文和它自己的说明', () => {
    expect(claudeApprovalRequest('Bash', { command: 'rm -rf out', description: '删掉输出目录' })).toEqual({
      kind: 'command',
      command: 'rm -rf out',
      cwd: null,
      reason: '删掉输出目录',
    })
  })

  it('改文件写出文件和具体改动', () => {
    expect(
      claudeApprovalRequest('Edit', {
        file_path: '/v/remotion/src/layers.tsx',
        old_string: 'size={48}',
        new_string: 'size={32}',
      }),
    ).toEqual({
      kind: 'file_change',
      changes: [{ path: '/v/remotion/src/layers.tsx', kind: 'update', diff: '-size={48}\n+size={32}' }],
      reason: null,
    })
  })

  it('找得到要改的那段时，补丁带上从第几行开始', () => {
    const locate = (path: string, before: string) => (path.endsWith('layers.tsx') && before === 'a\nb' ? 12 : null)
    expect(
      claudeApprovalRequest('Edit', { file_path: '/v/layers.tsx', old_string: 'a\nb', new_string: 'c' }, { locate }),
    ).toMatchObject({ changes: [{ diff: '@@ -12,2 +12,1 @@\n-a\n-b\n+c' }] })
    expect(
      claudeApprovalRequest('Edit', { file_path: '/v/other.tsx', old_string: 'x', new_string: 'y' }, { locate }),
    ).toMatchObject({ changes: [{ diff: '-x\n+y' }] })
    expect(claudeApprovalRequest('Write', { file_path: '/v/new.tsx', content: 'one\ntwo' }, { locate })).toMatchObject({
      changes: [{ diff: '@@ -0,0 +1,2 @@\n+one\n+two' }],
    })
  })

  it('其他工具写出名字和参数', () => {
    expect(
      claudeApprovalRequest('WebFetch', { url: 'https://example.com' }, { title: 'Claude wants to fetch' }),
    ).toEqual({
      kind: 'tool',
      name: 'WebFetch',
      input: '{\n  "url": "https://example.com"\n}',
      reason: 'Claude wants to fetch',
    })
  })

  it('批准原样放行，拒绝带上用户的话，取消还会中断这一轮', () => {
    const input = { command: 'ls' }
    expect(claudePermissionResult({ decision: 'accept', feedback: null }, input, 'tu')).toEqual({
      behavior: 'allow',
      updatedInput: input,
      toolUseID: 'tu',
    })
    expect(claudePermissionResult({ decision: 'decline', feedback: ' 别删，先备份 ' }, input, 'tu')).toEqual({
      behavior: 'deny',
      message: 'The user declined this tool call and said:\n别删，先备份',
      toolUseID: 'tu',
    })
    expect(claudePermissionResult({ decision: 'decline', feedback: null }, input, 'tu')).toMatchObject({
      message: 'User declined tool execution.',
    })
    expect(claudePermissionResult({ decision: 'cancel', feedback: null }, input, 'tu')).toEqual({
      behavior: 'deny',
      message: 'User cancelled tool execution.',
      toolUseID: 'tu',
      interrupt: true,
    })
  })
})

const ASK_INPUT = {
  questions: [
    {
      question: '这条视频用哪种基础风格？',
      header: '基础风格',
      multiSelect: false,
      options: [
        { label: '科技蓝 (推荐)', description: '深色底', preview: '┌ 深色 ┐' },
        { label: '极简白', description: '白底', preview: '┌ 白 ┐' },
      ],
    },
    {
      question: '开头放哪些？',
      header: '开头',
      multiSelect: true,
      options: [
        { label: '出镜口播', description: '' },
        { label: '产品录屏', description: '' },
      ],
    },
  ],
}

describe('Claude 的提问', () => {
  it('提问工具变成问题卡片，不另画工具调用那一行', () => {
    expect(classifyClaudeTool('AskUserQuestion')).toBe('question')
    expect(claudeApprovalRequest('AskUserQuestion', ASK_INPUT)).toEqual({
      kind: 'question',
      questions: [
        {
          header: '基础风格',
          question: '这条视频用哪种基础风格？',
          multiSelect: false,
          options: [
            { label: '科技蓝 (推荐)', description: '深色底', preview: '┌ 深色 ┐' },
            { label: '极简白', description: '白底', preview: '┌ 白 ┐' },
          ],
        },
        {
          header: '开头',
          question: '开头放哪些？',
          multiSelect: true,
          options: [
            { label: '出镜口播', description: '' },
            { label: '产品录屏', description: '' },
          ],
        },
      ],
    })
    const writes: string[] = []
    const mapper = new ClaudeTurnMapper({ item: (itemId) => writes.push(itemId), image: () => null }, 'turn_1')
    mapper.ensureTool('toolu_q', 'AskUserQuestion', ASK_INPUT)
    expect(writes).toEqual([])
  })

  it('回答按问题原文交回，多选用逗号连起来，自己写的跟在后面；备注和选中的预览放进 annotations', () => {
    const answers = [
      { picked: ['科技蓝 (推荐)'], other: null, note: '字再大一点' },
      { picked: ['出镜口播', '产品录屏'], other: '标题动画', note: null },
    ]
    expect(claudeQuestionAnswers(ASK_INPUT.questions as never, answers)).toEqual({
      answers: { '这条视频用哪种基础风格？': '科技蓝 (推荐)', '开头放哪些？': '出镜口播, 产品录屏, 标题动画' },
      annotations: { '这条视频用哪种基础风格？': { preview: '┌ 深色 ┐', notes: '字再大一点' } },
    })
    expect(
      claudePermissionResult({ decision: 'accept', feedback: null, answers }, ASK_INPUT, 'tu', 'AskUserQuestion'),
    ).toEqual({
      behavior: 'allow',
      updatedInput: { ...ASK_INPUT, ...claudeQuestionAnswers(ASK_INPUT.questions as never, answers) },
      toolUseID: 'tu',
    })
  })

  it('不回答时把负责人写的话交给助手；停止时中断这一轮', () => {
    expect(
      claudePermissionResult({ decision: 'decline', feedback: '先做第 3 场' }, ASK_INPUT, 'tu', 'AskUserQuestion'),
    ).toEqual({
      behavior: 'deny',
      message: 'The user did not answer these questions and sent this message instead:\n先做第 3 场',
      toolUseID: 'tu',
    })
    expect(
      claudePermissionResult({ decision: 'cancel', feedback: null }, ASK_INPUT, 'tu', 'AskUserQuestion'),
    ).toMatchObject({ behavior: 'deny', interrupt: true })
  })
})

describe.runIf(!CLAUDE_SUBSCRIPTION)('Claude 登录状态（发布版）', () => {
  it('用终端里的登录不算登录', () => {
    expect(claudeAuthenticated({ tokenSource: 'claude.ai', subscriptionType: 'max' }, 'login')).toBe(false)
    expect(claudeAuthenticated({ tokenSource: 'claude.ai', subscriptionType: 'max' })).toBe(false)
    expect(claudeAuthenticated({ apiKeySource: 'ANTHROPIC_API_KEY' })).toBe(true)
  })
})

describe.runIf(CLAUDE_SUBSCRIPTION)('Claude 登录状态（自用版，用终端里的登录）', () => {
  it.each([
    [undefined, false],
    [{ tokenSource: 'none' }, false],
    [{ tokenSource: 'none', apiKeySource: 'none' }, false],
    [{ tokenSource: 'claude.ai' }, true],
    [{ tokenSource: 'none', apiKeySource: 'ANTHROPIC_API_KEY' }, true],
    [{ tokenSource: 'none', subscriptionType: 'max' }, true],
    [{ apiProvider: 'bedrock' as const }, true],
  ])('%j → %s', (account, expected) => {
    expect(claudeAuthenticated(account, 'login')).toBe(expected)
  })
})

describe('插件工具返回的图片', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString('base64')

  function replayWithImages(messages: SDKMessage[]) {
    const items = new Map<string, ThreadItem>()
    const saved: ToolImageData[] = []
    const mapper = new ClaudeTurnMapper(
      {
        item: (itemId, item) => items.set(itemId, item),
        image: (image) => {
          saved.push(image)
          return { hash: `h${saved.length}`, mimeType: image.mimeType, caption: image.caption }
        },
      },
      'turn_1',
    )
    for (const message of messages) mapper.handle(message)
    return { items, saved }
  }

  const toolUse = {
    type: 'assistant',
    parent_tool_use_id: null,
    message: {
      id: 'msg_1',
      content: [{ type: 'tool_use', id: 'toolu_mcp', name: 'mcp__editor__grab_frames', input: { frames: [0, 90] } }],
    },
  } as unknown as SDKMessage

  it('Messages API 形状的图片块存成引用，前面那段文字作说明', () => {
    const result = {
      type: 'user',
      parent_tool_use_id: null,
      message: {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_mcp',
            content: [
              { type: 'text', text: '合成 Main（1080×1920，30 fps，共 900 帧）' },
              { type: 'text', text: '帧 0（0 秒）' },
              { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg } },
              { type: 'text', text: '渲染出错 · 帧 90：boom' },
            ],
          },
        ],
      },
    } as unknown as SDKMessage
    const { items, saved } = replayWithImages([toolUse, result])
    expect(saved).toEqual([{ mimeType: 'image/jpeg', data: jpeg, caption: '帧 0（0 秒）' }])
    const item = items.get('toolu_mcp')
    expect(item).toMatchObject({
      type: 'tool',
      name: 'editor/grab_frames',
      status: 'completed',
      images: [{ hash: 'h1', mimeType: 'image/jpeg', caption: '帧 0（0 秒）' }],
    })
    expect(JSON.stringify(item)).not.toContain(jpeg)
    expect(item?.type === 'tool' && item.output).toContain('渲染出错 · 帧 90：boom')
  })

  it('录下来的一次截帧：Claude Code 给的 Messages API 图片块，另存副本的那行说明不进文字和图片说明', () => {
    const recorded = JSON.parse(
      readFileSync(new URL('../test-fixtures/agents/claude-mcp-images.json', import.meta.url), 'utf8'),
    ) as SDKMessage[]
    const { items, saved } = replayWithImages(recorded)
    const item = [...items.values()].find((entry) => entry.type === 'tool')
    expect(saved.map((image) => [image.mimeType, image.caption])).toEqual([
      ['image/jpeg', '帧 1087（36.233 秒）'],
      ['image/jpeg', '帧 1110（37 秒）'],
      ['image/jpeg', '帧 1140（38 秒）'],
    ])
    expect(item).toMatchObject({ type: 'tool', name: 'editor/grab_frames', status: 'completed' })
    expect(item?.type === 'tool' && item.images?.length).toBe(3)
    expect(item?.type === 'tool' && item.output).toBe(
      '合成 CityWalkV15（1920×1080，30 fps，共 9290 帧）\n帧 1087（36.233 秒）\n帧 1110（37 秒）\n帧 1140（38 秒）',
    )
  })

  it('tool_result 里没有图片时从 tool_use_result 的 MCP 内容里取', () => {
    expect(
      claudeToolImages('saved to file', {
        content: [
          { type: 'text', text: '帧 3' },
          { type: 'image', data: jpeg, mimeType: 'image/png' },
        ],
      }),
    ).toEqual([{ mimeType: 'image/png', data: jpeg, caption: '帧 3' }])
    expect(claudeToolImages([{ type: 'text', text: 'x' }], null)).toEqual([])
  })

  it('MCP 工具名显示成 服务/工具', () => {
    expect(displayToolName('mcp__editor__grab_frames')).toBe('editor/grab_frames')
    expect(displayToolName('WebFetch')).toBe('WebFetch')
    expect(isMcpToolOf('mcp__editor__list_compositions', ['editor'])).toBe(true)
    expect(isMcpToolOf('mcp__editorx__list_compositions', ['editor'])).toBe(false)
  })
})
