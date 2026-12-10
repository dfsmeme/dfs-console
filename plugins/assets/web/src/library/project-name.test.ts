import { describe, expect, it } from 'vitest'
import { originText, projectTitle, unnamedProjectTitle } from './project-name'

describe('素材从哪来', () => {
  it('在项目里传的写项目名；不在项目里的分从目录导入和直接上传到素材库', () => {
    expect(originText({ projectId: 'prj_1', projectName: '002 城市漫步', imported: false }, true)).toBe('002 城市漫步')
    expect(originText({ projectId: 'prj_1', projectName: '002 城市漫步', imported: false }, false)).toBe('002 城市漫步')
    expect(originText({ projectId: null, projectName: null, imported: true }, true)).toBe('从目录导入')
    expect(originText({ projectId: null, projectName: null, imported: false }, false)).toBe('直接上传到素材库')
  })

  it('项目列表读到了、项目不在里面写"已移除的项目"；列表读不出来写"某个项目"，悬停写项目名读取失败；都不写 ID', () => {
    expect(originText({ projectId: 'prj_1', projectName: null, imported: true }, true)).toBe('已移除的项目')
    expect(originText({ projectId: 'prj_1', projectName: null, imported: false }, false)).toBe('某个项目')
    expect(projectTitle(null, null, true)).toBe('已移除的项目')
    expect(projectTitle(null, 'stale_dir', false)).toBe('项目名读取失败')
    expect(projectTitle('评审八', '901_r8_temp', false)).toBe('评审八 · 901_r8_temp')
    expect(unnamedProjectTitle(null, false)).toBe('项目名读取失败')
    expect(unnamedProjectTitle(null, true)).toBeUndefined()
    expect(unnamedProjectTitle('004', false)).toBeUndefined()
  })
})
