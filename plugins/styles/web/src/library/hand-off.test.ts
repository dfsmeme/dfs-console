import { describe, expect, it } from 'vitest'
import type { DraftDetail, StyleDetail } from '../../../shared/api'
import { sectionList } from '../../../shared/sections'
import {
  CHECK_LINE,
  CURATE_SKILL,
  CURATION_STOPPED_NOTE,
  checkHandoff,
  curationHandoff,
  IMPORT_LINE,
  PACKAGE_LINE,
  RESUME_LINE,
  SKILL_LINE,
  usageHandoff,
} from './hand-off'

const style: StyleDetail = {
  id: 'sty_01J0000000000000000000000A',
  name: '深色粒子风',
  brand: false,
  cover: true,
  shownCover: 'cover',
  look: '',
  sectionExamples: {},
  version: 1,
  updatedAt: 1,
  deleted: false,
  sections: {},
  examples: [],
  materials: { files: 52, bytes: 40_000_000 },
  originals: { files: 52, bytes: 40_000_000 },
  curation: 0,
  materialsChange: null,
  staleUsage: [],
  draft: null,
}

const stages = [
  { id: 'rough', name: '拆粗分镜', summary: '', pluginName: '分镜' },
  { id: 'render', name: '出片', summary: '', pluginName: '剪辑' },
]

describe('让助手起草的交接卡片', () => {
  it('写明风格 ID、资料、各环节和 skill', () => {
    const card = usageHandoff(style, sectionList(stages, []))
    expect(card.title).toBe('风格 · 深色粒子风')
    expect(card.handoff).toBe(`style-task-${style.id}`)
    expect(card.text.split('\n')).toEqual([
      '风格库里的风格「深色粒子风」，用法为空',
      `- 风格 ID：${style.id}`,
      '- 资料：52 个文件',
      '- 示例：0 个',
      '- 环节：拆粗分镜、出片',
      `请${SKILL_LINE()}`,
    ])
  })

  it('已有用法时不写为空', () => {
    const card = usageHandoff({ ...style, sections: { look: '黑底' } }, sectionList([], ['look']))
    expect(card.text.split('\n')[0]).toBe('风格库里的风格「深色粒子风」')
    expect(card.text).not.toContain('环节：')
  })
})

describe('让助手核对用法的交接卡片', () => {
  it('写明风格 ID、换资料的两版和各节点名不在了的文件、章节', () => {
    const card = checkHandoff(
      {
        ...style,
        materialsChange: { from: 3, to: 4 },
        staleUsage: [
          { section: 'rough', files: [], chapters: ['时长分档'] },
          { section: 'overview', files: ['10_学习清单.md'], chapters: [] },
        ],
      },
      sectionList(stages, ['overview']),
    )
    expect(card.handoff).toBe(`style-task-${style.id}`)
    expect(card.text.split('\n')).toEqual([
      '风格库里的风格「深色粒子风」的资料换了新版本',
      `- 风格 ID：${style.id}`,
      '- 资料：第 3 版 → 第 4 版',
      '- 节「总述」点名的资料已不存在：10_学习清单.md',
      '- 节「拆粗分镜」点名的资料已不存在：「时长分档」',
      `请${CHECK_LINE()}`,
    ])
  })
})

const draft: DraftDetail = {
  id: style.id,
  kind: 'import',
  name: '深色粒子风',
  cover: false,
  base: null,
  source: '深色粒子风_风格系统_v1.zip',
  originals: { files: 52, bytes: 37_748_736 },
  createdAt: 1,
  updatedAt: 1,
  thread: null,
  materials: { files: 52, bytes: 37_748_736 },
  record: { entries: [], dropped: [], base: null, restored: [] },
  usage: [],
  examples: 0,
  carried: [],
  review: [],
  restored: [],
  originalsChange: null,
}

describe('让助手整理导入的交接卡片', () => {
  it('写明风格 ID、原件几个文件多大，点名 skill 的「导入」；给工作台一句子对话停了时转告负责人的话', () => {
    const card = curationHandoff(draft)
    expect(card.title).toBe('整理风格 · 深色粒子风')
    expect(card.stoppedNote).toBe(CURATION_STOPPED_NOTE())
    expect(card.stoppedNote).toContain('重新交给助手')
    expect(card.audience).toBe('curation')
    expect(card.text.split('\n')).toEqual([
      '整理风格「深色粒子风」：导入',
      `- 风格 ID：${style.id}`,
      '- 原件：52 个文件，36.0 MB（深色粒子风_风格系统_v1.zip）',
      `请${CURATE_SKILL()}${IMPORT_LINE()}`,
    ])
  })

  it('导入新版本写明照哪一版、新旧原件的差别、照做了的和负责人恢复过的；接着整理时说暂存的还在', () => {
    const note = { kind: 'remove' as const, path: null, original: 'a.md', reason: '重复', why: '原件没变' }
    const card = curationHandoff(
      {
        ...draft,
        kind: 'package',
        base: 2,
        source: 'v2.zip',
        carried: [note, note],
        review: [note],
        restored: [
          { path: '00_索引.md', changed: false },
          { path: '02_视觉语法.md', changed: true },
        ],
        originalsChange: { added: [], removed: [], changed: [{ path: 'a.md', size: 1, kind: 'markdown' }] },
      },
      true,
    )
    expect(card.text.split('\n')).toEqual([
      '整理风格「深色粒子风」：导入新版本',
      `- 风格 ID：${style.id}（照第 2 版的整理）`,
      '- 新原件：52 个文件，36.0 MB（v2.zip）',
      '- 和上次的原件比：改 1',
      '- 原件没变、已照上次做了的：2 处',
      '- 要你看的：1 处',
      '- 负责人上次恢复过原样的：2 个（新原件里没变的 1 个不再改，变了的 1 个照新原件整理）',
      RESUME_LINE(),
      `请${CURATE_SKILL()}${PACKAGE_LINE()}`,
    ])
  })
})
