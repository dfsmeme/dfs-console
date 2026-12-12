import { describe, expect, it } from 'vitest'
import { labelBesideBadge, PROJECT_BADGE_TONES, projectBadge, projectBadgeLook, projectBadges } from './project-badge'

describe('projectBadge', () => {
  it('编号开头的取编号', () => {
    expect(projectBadge('002_city_walk')).toBe('002')
    expect(projectBadge('014')).toBe('014')
  })

  it('没有编号的取名字的头两个字', () => {
    expect(projectBadge('citywalk')).toBe('CI')
    expect(projectBadge('短剧合集')).toBe('短剧')
    expect(projectBadge('_draft')).toBe('DR')
    expect(projectBadge('1234_x')).toBe('12')
    expect(projectBadge('scratch-002')).toBe('SC')
  })

  it('名字是空的也有东西显示', () => {
    expect(projectBadge('')).toBe('?')
  })
})

describe('项目图标的颜色和字在同一个列表里分得开', () => {
  it('同一个项目总是同一种颜色，落在 1 到 6 之间；不在列表里的按名字取', () => {
    const project = { id: 'prj_01M7S3VZT66F84KFRSKQG5T80D', name: 'citywalk' }
    expect(projectBadgeLook(project)).toEqual(projectBadgeLook({ ...project }))
    for (let i = 0; i < 50; i++) {
      const { tone } = projectBadgeLook({ id: `prj_${i}`, name: `p${i}` })
      expect(tone).toBeGreaterThanOrEqual(1)
      expect(tone).toBeLessThanOrEqual(PROJECT_BADGE_TONES)
    }
  })

  it('列表里不超过六个时颜色都不一样', () => {
    const projects = [
      { id: 'prj_01A', name: '001_r6r_test' },
      { id: 'prj_01B', name: 'scratch-002' },
      { id: 'prj_01C', name: '002_r6r_two' },
      { id: 'prj_01D', name: '003_x' },
      { id: 'prj_01E', name: 'citywalk' },
      { id: 'prj_01F', name: '短剧合集' },
    ]
    const looks = projectBadges(projects)
    expect(new Set([...looks.values()].map((look) => look.tone)).size).toBe(6)
  })

  it('超过六个时每种颜色最多差一个', () => {
    const projects = Array.from({ length: 14 }, (_, i) => ({
      id: `prj_${i.toString().padStart(2, '0')}`,
      name: `${i}`,
    }))
    const counts = new Map<number, number>()
    for (const look of projectBadges(projects).values()) counts.set(look.tone, (counts.get(look.tone) ?? 0) + 1)
    expect(Math.max(...counts.values()) - Math.min(...counts.values())).toBeLessThanOrEqual(1)
  })

  it('先加进来的项目颜色不因为后加的变；顺序不同算出来一样', () => {
    const first = [
      { id: 'prj_01A', name: '001_a' },
      { id: 'prj_01B', name: '002_b' },
    ]
    const more = [...first, { id: 'prj_01C', name: '003_c' }]
    const before = projectBadges(first)
    const after = projectBadges([...more].reverse())
    for (const project of first) expect(after.get(project.id)).toEqual(before.get(project.id))
  })

  it('编号一样的几个，字里再加名字的头一个字母分开', () => {
    const looks = projectBadges([
      { id: 'prj_01A', name: '001_deck' },
      { id: 'prj_01B', name: '001_r4test' },
      { id: 'prj_01C', name: '002_deck' },
      { id: 'prj_01D', name: 'scratch-a' },
      { id: 'prj_01E', name: 'scratch-b' },
    ])
    expect(looks.get('prj_01A')?.label).toBe('01D')
    expect(looks.get('prj_01B')?.label).toBe('01R')
    expect(looks.get('prj_01C')?.label).toBe('002')
    expect(looks.get('prj_01D')?.label).toBe('SA')
    expect(looks.get('prj_01E')?.label).toBe('SB')
  })
})

describe('徽标旁边的项目名', () => {
  it('徽标写了编号时去掉名字开头的编号和下划线；没有编号的照旧', () => {
    expect(labelBesideBadge('007_iphone_teardown')).toBe('iphone_teardown')
    expect(labelBesideBadge('003 aroll')).toBe('aroll')
    expect(labelBesideBadge('007')).toBe('007')
    expect(labelBesideBadge('scratch-a')).toBe('scratch-a')
    expect(labelBesideBadge('键盘测评')).toBe('键盘测评')
  })
})
