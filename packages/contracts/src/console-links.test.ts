import { describe, expect, it } from 'vitest'
import {
  cardMeta,
  cardOf,
  createdMeta,
  createdTargetsOf,
  pageViewLink,
  projectViewLink,
  subjectMeta,
  subjectOf,
  threadViewLink,
  withSubject,
} from './console-links.ts'

describe('工作台里能点的地址', () => {
  it('对话里开一种窗口，按窗口键开的带键值，键值和参数都编码', () => {
    expect(threadViewLink('thr_1', { window: 'editor.viewer', key: 'remotion/public/a b.mp4' })).toBe(
      '/t/thr_1?tab=editor.viewer&key=remotion%2Fpublic%2Fa+b.mp4',
    )
    expect(threadViewLink('thr_1', { window: 'editor' })).toBe('/t/thr_1?tab=editor')
  })

  it('插件不知道对话时用进工程的地址，定位参数放进 view', () => {
    expect(projectViewLink('prj_1', { window: 'editor', params: { file: 'remotion/public/a.mp4' } })).toBe(
      '/p/prj_1?tab=editor&view=file%3Dremotion%252Fpublic%252Fa.mp4',
    )
    expect(projectViewLink('prj_1', { window: 'editor.viewer', key: 'resources/rec/录屏.mp4', params: {} })).toBe(
      `/p/prj_1?tab=editor.viewer&key=${encodeURIComponent('resources/rec/录屏.mp4')}`,
    )
  })

  it('整页带工程和定位参数，都不给时就是整页', () => {
    expect(pageViewLink('assets', { params: { asset: 'ast_01' } })).toBe('/g/assets?view=asset%3Dast_01')
    expect(pageViewLink('assets', { project: 'prj_1' })).toBe('/g/assets?project=prj_1')
    expect(pageViewLink('assets')).toBe('/g/assets')
  })
})

describe('建成声明', () => {
  it('工具返回的 _meta 里取出要开的窗口，写错的整个不认', () => {
    const meta = createdMeta([{ window: 'storyboard', params: { panel: 'p1' } }])
    expect(meta).toEqual({ 'dfs/created': [{ window: 'storyboard', params: { panel: 'p1' } }] })
    expect(createdTargetsOf(meta)).toEqual([{ window: 'storyboard', params: { panel: 'p1' } }])
    expect(createdTargetsOf({ 'dfs/created': [{ window: '' }] })).toEqual([])
    expect(createdTargetsOf({ 'dfs/created': [] })).toEqual([])
    expect(createdTargetsOf({ other: 1 })).toEqual([])
    expect(createdTargetsOf(undefined)).toEqual([])
  })

  it('最多带 8 个', () => {
    const many = Array.from({ length: 10 }, (_, at) => ({ window: `w${at}` }))
    expect(createdMeta(many)['dfs/created']).toHaveLength(8)
  })
})

describe('插件卡片', () => {
  it('工具返回的 _meta 里取出卡片：窗口、参数和标题', () => {
    const card = { window: 'styles', params: { proposals: 'prb_1' }, title: '风格提议 · 深色粒子风' }
    expect(cardMeta(card)).toEqual({ 'dfs/card': card })
    expect(cardOf(cardMeta(card))).toEqual(card)
  })

  it('没有标题、参数名不对、超过 8 个参数的都不认', () => {
    expect(cardOf({ 'dfs/card': { window: 'styles', title: ' ' } })).toBeNull()
    expect(cardOf({ 'dfs/card': { window: 'styles', title: '提议', params: { 'bad-name': '1' } } })).toBeNull()
    const many = Object.fromEntries(Array.from({ length: 9 }, (_, at) => [`p${at}`, '1']))
    expect(cardOf({ 'dfs/card': { window: 'styles', title: '提议', params: many } })).toBeNull()
    expect(cardOf({ other: 1 })).toBeNull()
    expect(cardOf(null)).toBeNull()
  })
})

describe('工具的对象', () => {
  it('_meta 里的一句短名，空白并成一个空格，太长截断', () => {
    expect(subjectMeta(' 录音_(0042).wav \n')).toEqual({ 'dfs/subject': '录音_(0042).wav' })
    expect(subjectMeta('  ')).toEqual({})
    expect(subjectMeta(null)).toEqual({})
    expect(subjectOf(subjectMeta('第 3 条 · 镜头 3.2'))).toBe('第 3 条 · 镜头 3.2')
    expect(subjectOf(subjectMeta('长'.repeat(300)))).toHaveLength(120)
    expect(subjectOf({ 'dfs/subject': 3 })).toBeNull()
    expect(subjectOf(undefined)).toBeNull()
  })

  it('补进工具返回的 _meta，原有的留着；出错的和没有对象的原样', () => {
    const result = { content: [], _meta: { 'dfs/created': [] } }
    expect(withSubject(result, 'a.wav')._meta).toEqual({ 'dfs/created': [], 'dfs/subject': 'a.wav' })
    expect(withSubject({ content: [], isError: true }, 'a.wav')).toEqual({ content: [], isError: true })
    expect(withSubject(result, '')).toBe(result)
  })
})
