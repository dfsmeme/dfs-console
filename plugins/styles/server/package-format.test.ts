import { describe, expect, it } from 'vitest'
import {
  exampleFileName,
  parseUsage,
  proposalsMarkdown,
  readManifest,
  usageMarkdown,
  usageNames,
} from './package-format.ts'

describe('导出的用法', () => {
  it('写成 Markdown，每节一个标题；读回来照原样，节里自己的标题不打断', () => {
    const markdown = usageMarkdown('深色粒子风', [
      { id: 'overview', name: '总述', text: '先读 00。\n\n## 资料里的小节\n照抄。' },
      { id: 'look', name: '长相', text: '' },
      { id: 'rough', name: '拆粗分镜', text: '  一条一个主语。 ' },
    ])
    expect(markdown).toBe(
      '# 深色粒子风\n\n## 总述\n\n<!-- dfs-style-section: overview -->\n\n先读 00。\n\n## 资料里的小节\n照抄。\n\n## 拆粗分镜\n\n<!-- dfs-style-section: rough -->\n\n一条一个主语。\n',
    )
    expect(parseUsage(markdown)).toEqual({ overview: '先读 00。\n\n## 资料里的小节\n照抄。', rough: '一条一个主语。' })
    expect(parseUsage(markdown.replaceAll('\n', '\r\n'))).toEqual(parseUsage(markdown))
    expect(parseUsage('# 只有标题')).toEqual({})
    expect(usageNames(markdown)).toEqual({ overview: '总述', rough: '拆粗分镜' })
  })

  it('style.json：不是这个格式的当普通文件；是这个格式但不对的写原因', () => {
    expect(readManifest(Buffer.from('{"name":"x"}'))).toBeNull()
    expect(readManifest(Buffer.from('nope'))).toBeNull()
    expect(readManifest(Buffer.from('{"format":"dfs-style","formatVersion":2}'))).toMatchObject({ ok: false })
    const name = '长'.repeat(61)
    const old = { format: 'dfs-style', formatVersion: 2, id: 'sty_01M8SPMJK9KNY0ASCG9XMC0NK2', name, brand: false }
    const rest = { cover: null, version: 1, exportedAt: 1, usage: 'usage.md', examples: [] }
    expect(readManifest(Buffer.from(JSON.stringify({ ...old, ...rest })))).toMatchObject({ manifest: { name } })
  })

  it('另外加的示例按先后编号，文件名里不能当路径的字换掉', () => {
    expect(exampleFileName(0, '截图.png')).toBe('examples/001-截图.png')
    expect(exampleFileName(11, 'a/b:c.png')).toBe('examples/012-b_c.png')
  })
})

describe('采纳过的加固', () => {
  const record = {
    id: 'prp_1',
    kind: 'rule' as const,
    section: 'overview',
    find: '- 字幕 38–42px',
    text: '',
    reason: '挪到设计镜头',
    conflict: null,
    sources: [{ kind: 'message' as const, label: '总述里那条去掉', link: '/t/thr_1' }],
    projectName: '粒子测试',
    threadTitle: '做竖屏',
    createdAt: Date.UTC(2026, 11, 8),
    decidedAt: Date.UTC(2026, 11, 8),
    finalText: '',
    edited: false,
    adoptedVersion: 7,
  }

  it('去掉的一段写"去掉"和那段字，不写空的"改成"', () => {
    const markdown = proposalsMarkdown('深色粒子风', [record], () => '总述')
    expect(markdown).toContain(
      '## 1. 用法「总述」 · 规矩 · 第 7 版\n\n去掉：\n\n> - 字幕 38–42px\n\n为什么：挪到设计镜头',
    )
    expect(markdown).not.toContain('改成')
    expect(markdown).not.toContain('原来')
  })

  it('改的写原来和改成，加的只写加', () => {
    const changed = proposalsMarkdown('x', [{ ...record, text: '- 字幕至少 56px' }], () => '设计镜头')
    expect(changed).toContain('原来：\n\n> - 字幕 38–42px\n\n改成：\n\n> - 字幕至少 56px')
    const added = proposalsMarkdown('x', [{ ...record, find: null, text: '- 口播 16 字以内' }], () => '拆粗分镜')
    expect(added).toContain('加：\n\n> - 口播 16 字以内')
  })

  it('示例写文件名：加的、改说明的带说明，去掉的只写文件名', () => {
    const counter = { ...record, kind: 'counter' as const, example: 'particle_r1.mp4-第2秒.jpg' }
    const added = proposalsMarkdown('x', [{ ...counter, find: null, text: '不要这样：空画面' }], () => '做样片')
    expect(added).toContain('加示例：particle_r1.mp4-第2秒.jpg\n\n> 不要这样：空画面')
    const removed = proposalsMarkdown('x', [{ ...counter, find: 'ex_1', text: '' }], () => '做样片')
    expect(removed).toContain('去掉示例：particle_r1.mp4-第2秒.jpg\n\n为什么')
    const changed = proposalsMarkdown('x', [{ ...counter, find: 'ex_1', text: '粒子要一直在' }], () => '做样片')
    expect(changed).toContain('改示例的说明：particle_r1.mp4-第2秒.jpg\n\n> 粒子要一直在')
  })
})
