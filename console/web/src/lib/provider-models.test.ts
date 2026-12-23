import { describe, expect, it } from 'vitest'
import {
  displayModels,
  EMPTY_MODEL_PREFERENCES,
  editModels,
  filterModels,
  type ModelEdit,
  type ModelPreferences,
  moveModel,
  pickerModels,
} from '../../../shared/provider-models'

const reported = [
  { id: 'opus', name: 'Opus', description: null, efforts: [], defaultEffort: null, fast: false, ultracode: false },
  { id: 'sonnet', name: 'Sonnet', description: null, efforts: [], defaultEffort: null, fast: false, ultracode: false },
  { id: 'haiku', name: 'Haiku', description: '快', efforts: [], defaultEffort: null, fast: false, ultracode: false },
]

const ids = (models: { id: string }[]) => models.map((model) => model.id)

describe('模型列表', () => {
  it('没设过时按 provider 报的顺序', () => {
    expect(ids(displayModels(reported, EMPTY_MODEL_PREFERENCES))).toEqual(['opus', 'sonnet', 'haiku'])
  })

  it('收藏在前，再按排过的顺序，自定义的接在后面，隐藏的放最后', () => {
    const models = displayModels(reported, {
      favorites: ['haiku'],
      order: ['sonnet', 'opus'],
      hidden: ['opus'],
      custom: [
        { id: 'claude-x', name: 'X' },
        { id: 'sonnet', name: '重了' },
      ],
    })
    expect(ids(models)).toEqual(['haiku', 'sonnet', 'claude-x', 'opus'])
    expect(models.find((model) => model.id === 'sonnet')).toMatchObject({ name: 'Sonnet', custom: false })
    expect(models.find((model) => model.id === 'claude-x')).toMatchObject({ custom: true, hidden: false })
  })

  it('输入框：不列隐藏的，正选着的除外；收藏了但 provider 没报的不列', () => {
    const preferences = { ...EMPTY_MODEL_PREFERENCES, hidden: ['opus', 'sonnet'], favorites: ['gone'] }
    expect(ids(pickerModels(reported, preferences, 'haiku'))).toEqual(['haiku'])
    expect(ids(pickerModels(reported, preferences, 'opus'))).toEqual(['haiku', 'opus'])
    expect(ids(displayModels(reported, preferences))).toContain('gone')
  })

  it('上移下移只在同一组里', () => {
    const models = displayModels(reported, { ...EMPTY_MODEL_PREFERENCES, favorites: ['haiku'] })
    expect(moveModel(models, 'opus', 1)).toMatchObject({ id: 'opus', beside: 'sonnet', after: true })
    expect(moveModel(models, 'sonnet', 1)).toBeNull()
    expect(moveModel(models, 'opus', -1)).toBeNull()
    expect(moveModel(models, 'haiku', -1)).toBeNull()
  })
})

describe('改模型偏好', () => {
  const apply = (preferences: ModelPreferences, edit: ModelEdit | null) => {
    const next = edit && editModels(preferences, edit)
    if (!next || typeof next === 'string') throw new Error(String(next))
    return { ...preferences, ...next }
  }

  it('移动接在最新的顺序上：先后移两个、别处刚加的都留着', () => {
    const shown = displayModels(reported, EMPTY_MODEL_PREFERENCES)
    const first = apply(EMPTY_MODEL_PREFERENCES, moveModel(shown, 'opus', 1))
    expect(first.order).toEqual(['sonnet', 'opus', 'haiku'])
    expect(apply(first, moveModel(shown, 'haiku', -1)).order).toEqual(['haiku', 'sonnet', 'opus'])
    expect(apply({ ...first, order: ['x', ...first.order] }, moveModel(shown, 'opus', 1)).order).toContain('x')
  })

  it('收藏、隐藏只增减点到的，重复做结果一样', () => {
    const on: ModelEdit = { type: 'favorite', ids: ['opus'], on: true }
    const once = apply({ ...EMPTY_MODEL_PREFERENCES, favorites: ['haiku'] }, on)
    expect(once.favorites).toEqual(['haiku', 'opus'])
    expect(apply(once, on)).toEqual(once)
    const hidden = apply(EMPTY_MODEL_PREFERENCES, { type: 'hidden', ids: ['opus', 'sonnet'], on: true })
    expect(apply(hidden, { type: 'hidden', ids: ['opus'], on: false }).hidden).toEqual(['sonnet'])
  })

  it('删自定义模型连带收藏、顺序；已在别处删的不能改名，重复的不能加', () => {
    const preferences = { hidden: [], order: ['x', 'opus'], favorites: ['x', 'opus'], custom: [{ id: 'x', name: 'X' }] }
    const removed = apply(preferences, { type: 'remove', id: 'x' })
    expect(removed).toEqual({ hidden: [], order: ['opus'], favorites: ['opus'], custom: [] })
    expect(editModels(removed, { type: 'rename', id: 'x', name: 'Y' })).toBe('gone')
    expect(editModels(preferences, { type: 'add', id: 'x', name: 'Y' })).toBe('exists')
  })
})

describe('filterModels', () => {
  const models = [
    { id: 'claude-opus-5-5', name: 'Opus 5.5' },
    { id: 'claude-sonnet-5-5', name: 'Sonnet 5.5' },
    { id: 'claude-haiku-4-5', name: 'Haiku 4.5' },
  ]

  it('按名字和 ID 筛，不分大小写，几个词都要有', () => {
    expect(filterModels(models, '').map((model) => model.name)).toEqual(['Opus 5.5', 'Sonnet 5.5', 'Haiku 4.5'])
    expect(filterModels(models, 'SONNET').map((model) => model.name)).toEqual(['Sonnet 5.5'])
    expect(filterModels(models, '5.5').map((model) => model.name)).toEqual(['Opus 5.5', 'Sonnet 5.5'])
    expect(filterModels(models, 'haiku 4-5').map((model) => model.name)).toEqual(['Haiku 4.5'])
    expect(filterModels(models, 'gpt')).toEqual([])
  })
})
