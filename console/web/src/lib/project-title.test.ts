import { describe, expect, it } from 'vitest'
import { projectHint, projectLabel, shownTitle } from '../../../shared/project-title'

describe('项目的标题', () => {
  it('新建时填了标题：标题是主名，目录名作次要信息', () => {
    const project = { name: '001_r4test', title: '第四轮的测试片' }
    expect(shownTitle(project)).toBe('第四轮的测试片')
    expect(projectLabel(project)).toBe('第四轮的测试片')
    expect(projectHint(project)).toBe('第四轮的测试片 · 001_r4test')
  })

  it('没填标题（默认是"编号 短名"）、没有标题时只用目录名', () => {
    expect(shownTitle({ name: '001_r4test', title: '001 r4test' })).toBeNull()
    expect(shownTitle({ name: '002_city_walk', title: '002 city_walk' })).toBeNull()
    expect(shownTitle({ name: '003_x', title: null })).toBeNull()
    expect(projectLabel({ name: '002_city_walk', title: '002 city_walk' })).toBe('002_city_walk')
    expect(projectLabel({ name: '003_x', title: null })).toBe('003_x')
    expect(projectHint({ name: '003_x', title: null })).toBe('003_x')
  })
})
