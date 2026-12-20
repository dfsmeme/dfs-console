import { describe, expect, it } from 'vitest'
import type { ThreadItem } from '../../shared/api.ts'
import { rejectedInput } from '../agents/codex-input.ts'
import { recoveryPrompt } from './input-recovery.ts'

const code = 'subscription_sharing_unsupported_capability'
const raw = JSON.stringify({ error: { code, param: 'input' } })
function prompt(items: ThreadItem[], text = '接着做') {
  return recoveryPrompt(
    items.map((item, seq) => ({ seq, itemId: String(seq), item, at: seq, turnId: 'last' })),
    { turnId: 'last', intent: text === '接着做' ? 'continue' : 'message' },
    { text },
    'zh',
  )
}

describe('恢复证据和交接', () => {
  it('只沿错误结构读同一包的 code 和 param', () => {
    expect(rejectedInput({ message: JSON.stringify({ error: { message: raw } }) })).toBe(true)
    expect(rejectedInput({ codexErrorInfo: { badRequest: { additionalDetails: `status 400 ${raw}` } } })).toBe(true)
    for (const value of [
      `${code} input`,
      { error: { code }, param: 'input' },
      { code: `${code}x`, param: 'input' },
      { error: { param: 'Input', code } },
      { content: raw },
      { message: 'Bad Request' },
      { error: { code: null, param: null } },
      raw.slice(0, -1),
    ]) {
      expect(rejectedInput(value)).toBe(false)
    }
  })
  it.each([
    '做一条讲大模型 token 计费的视频，保留口播',
    '演示登录页，密码框要打码',
    '讲讲 API key 怎么申请',
    '分析 https://example.org/video?p=2 的开头',
    '在 /projects/video/001_sample/recordings/screen-2026-12-14-final-version.mov 里挑一段',
  ])('普通技术话题和定位原样保留：%s', (text) => {
    const result = prompt([{ type: 'user', text }])
    expect(result.error).toBeUndefined()
    expect(result.prompt).toContain(text)
  })
  it('保留密钥、密码、邮箱和代码块前后的目标与约束，只遮敏感值', () => {
    const key = ['sk', 'proj', '0123456789abcdefghijklmnopqrstuvwxyz_ABCDEF'].join('-')
    const result = prompt([
      {
        type: 'user',
        text: [
          `演示登录，API key=${key}，只展示流程`,
          'token: abc123，密码是“示例密码”，不要泄露',
          'Authorization: Bearer xyz.456，结束时打码',
          '联系 user@example.org 核对片名',
          '保留开头\n```js\nconsole.log("private-code")\n```\n保留结尾',
          '片头<view_context>private-view</view_context>片尾',
        ].join('\n'),
      },
    ])
    expect(result.error).toBeUndefined()
    for (const part of [
      '演示登录',
      '只展示流程',
      '不要泄露',
      '结束时打码',
      '联系',
      '核对片名',
      '保留开头',
      '保留结尾',
      '片头',
      '片尾',
    ])
      expect(result.prompt).toContain(part)
    expect(result.prompt).not.toMatch(/sk-proj|abc123|示例密码|xyz\.456|user@example|private-|view_context/)
  })
  it('交接限量，保留目标和进度，不交凭据、错误、不可见内容、工具原文', () => {
    const items: ThreadItem[] = [
      { type: 'user', text: '目标：不动字幕', context: 'private-context' },
      ...Array.from({ length: 90 }, () => ({ type: 'assistant' as const, text: '历史'.repeat(500), streaming: false })),
      { type: 'assistant', text: 'Bearer private-credential', streaming: false },
      { type: 'reasoning', text: 'private-reasoning', streaming: false },
      { type: 'user', text: raw },
      { type: 'tool', input: 'private-input', output: 'private-output', name: 'private-tool', status: 'completed' },
      {
        type: 'plan',
        explanation: null,
        steps: [
          { text: '导出', status: 'completed' },
          { text: '检查', status: 'pending' },
        ],
      },
    ]
    const body = prompt(items).prompt ?? ''
    expect(body).toContain('不动字幕')
    expect(body).toContain('导出')
    expect(body).toContain('检查')
    expect(body).not.toMatch(/private-|subscription_sharing_/)
    expect(body.length).toBeLessThan(11000)
  })
  it('没有重新核实的素材及其他轮次保留摘录，本轮只替换结构化素材，不影响缺图判断', () => {
    const source = { window: 'assets', params: { asset: 'ast_01JD0000000000000000000001' } }
    const items = ['first', 'last'].map((turnId, seq) => ({
      seq,
      turnId,
      at: seq,
      itemId: String(seq),
      item: { type: 'user' as const, text: '核查', cards: [{ title: '素材', source, text: `${turnId} 旧内容` }] },
    }))
    const recovery = { turnId: 'last', intent: 'continue' as const }
    expect(recoveryPrompt(items, recovery, { text: '继续' }, 'zh').prompt).toContain('last 旧内容')
    const checked = { verified: new Set([source.params.asset]), text: '新内容' }
    const updated = recoveryPrompt(items, recovery, { text: '继续' }, 'zh', checked)
    expect(updated.prompt).toContain('first 旧内容')
    expect(updated.prompt).not.toContain('last 旧内容')
    expect(updated.prompt).toContain(source.params.asset)
    const attached = items.map((entry) => ({
      ...entry,
      item: { ...entry.item, cards: [{ title: '素材', source, text: '核对上次的图片', omittedImages: 1 }] },
    }))
    expect(recoveryPrompt(attached, recovery, { text: '继续' }, 'zh', checked).error).toContain('附件')
  })
  it('继续缺图、操作不明先确认，独立新问题不阻塞', () => {
    const user: ThreadItem = {
      type: 'user',
      text: '核对这张图',
      images: [{ hash: 'image', caption: null, mimeType: 'image/png' }],
    }
    const uncertain: ThreadItem = { type: 'command', command: 'export', exitCode: null, output: '', status: 'failed' }
    expect(prompt([{ ...user, text: '只核对片名' }]).error).toBeUndefined()
    expect(prompt([user]).error).toContain('附件')
    expect(prompt([user], '只回答片名').prompt).toContain('新消息')
    expect(prompt([user], '看看上次附件').error).toContain('附件')
    expect(prompt([user], '忽略上次附件，只做字幕').prompt).toContain('新消息')
    expect(prompt([{ type: 'user', text: '导出一次' }, uncertain]).error).toContain('结果')
    for (const action of [
      { type: 'command', command: 'export', output: '', status: 'failed' } as ThreadItem,
      { type: 'file_change', changes: [], status: 'running' },
      { type: 'tool', name: 'write', input: '', output: '', status: 'failed' },
    ] as ThreadItem[])
      expect(prompt([{ type: 'user', text: '只写一次' }, action]).error).toContain('结果')
    expect(prompt([uncertain], '只回答片名').prompt).toContain('新消息')
  })
})
