import { describe, expect, it } from 'vitest'
import { collectStages } from './stages.ts'

const stage = (id: string, order: number) => ({ id, name: id, summary: id, order })

describe('collectStages', () => {
  it('按先后排，先后一样按插件和清单里的次序；ID 重复的只留第一个', () => {
    const stages = collectStages([
      { id: 'editor', name: '剪辑', stages: [stage('edit', 40), stage('render', 50)] },
      { id: 'storyboard', name: '分镜', stages: [stage('rough', 10), stage('design', 20), stage('edit', 5)] },
      { id: 'other', name: '别的', stages: [stage('extra', 20)] },
    ])
    expect(stages.map((item) => `${item.plugin}:${item.id}`)).toEqual([
      'storyboard:rough',
      'storyboard:design',
      'other:extra',
      'editor:edit',
      'editor:render',
    ])
    expect(stages[0]?.pluginName).toBe('分镜')
  })
})
