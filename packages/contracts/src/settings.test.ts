import { describe, expect, it } from 'vitest'
import { checkSettingValue, SettingDeclaration, SettingInput, SettingKey } from './settings.ts'

describe('SettingKey', () => {
  it('工作台、插件和 provider 的键', () => {
    for (const key of ['console.theme', 'plugins.editor.proxyWidth', 'providers.codex.effort', 'plugins.my-tool.x']) {
      expect(SettingKey.safeParse(key).success).toBe(true)
    }
  })

  it('拒绝没有分段、大写开头和奇怪的字符', () => {
    for (const key of ['theme', 'Console.theme', 'console..theme', 'console.theme/x', 'console.Theme', '']) {
      expect(SettingKey.safeParse(key).success).toBe(false)
    }
  })
})

describe('checkSettingValue', () => {
  it('开关只认布尔值', () => {
    const input = SettingInput.parse({ type: 'boolean' })
    expect(checkSettingValue(input, true)).toEqual({ ok: true, value: true })
    expect(checkSettingValue(input, 'true').ok).toBe(false)
  })

  it('数字要在范围里、对齐步长', () => {
    const input = SettingInput.parse({ type: 'number', min: 320, max: 3840, step: 10, unit: 'px' })
    expect(checkSettingValue(input, 1280)).toEqual({ ok: true, value: 1280 })
    expect(checkSettingValue(input, 100)).toEqual({ ok: false, error: '数值需在 320px 到 3840px 之间' })
    expect(checkSettingValue(input, 1285)).toEqual({ ok: false, error: '数值需为 10px 的整数倍' })
    expect(checkSettingValue(input, Number.NaN).ok).toBe(false)
    expect(checkSettingValue(input, '1280').ok).toBe(false)
  })

  it('小数步长不被浮点误差拦下', () => {
    const input = SettingInput.parse({ type: 'number', min: 0, max: 1, step: 0.1 })
    expect(checkSettingValue(input, 0.3).ok).toBe(true)
  })

  it('文字去掉首尾空白，不能是空的，不能超长', () => {
    const input = SettingInput.parse({ type: 'string', maxLength: 5 })
    expect(checkSettingValue(input, '  abc ')).toEqual({ ok: true, value: 'abc' })
    expect(checkSettingValue(input, '   ')).toEqual({ ok: false, error: '不能为空' })
    expect(checkSettingValue(input, 'abcdef')).toEqual({ ok: false, error: '最多 5 个字符' })
  })

  it('可空的文字空着就是空字符串，默认值也可以是空的', () => {
    const input = SettingInput.parse({ type: 'string', optional: true })
    expect(checkSettingValue(input, '  ')).toEqual({ ok: true, value: '' })
    expect(checkSettingValue(input, ' x ')).toEqual({ ok: true, value: 'x' })
    expect(
      SettingDeclaration.safeParse({
        name: 'extra',
        label: '额外',
        input: { type: 'string', optional: true },
        default: '',
      }).success,
    ).toBe(true)
  })

  it('选项只认列出的值', () => {
    const input = SettingInput.parse({
      type: 'enum',
      options: [
        { value: 'light', label: '亮色' },
        { value: 'dark', label: '暗色' },
      ],
    })
    expect(checkSettingValue(input, 'dark').ok).toBe(true)
    expect(checkSettingValue(input, 'blue')).toEqual({ ok: false, error: '只能选 亮色、暗色' })
  })
})

describe('SettingInput', () => {
  it('数字的最小值不能大于最大值', () => {
    expect(SettingInput.safeParse({ type: 'number', min: 2, max: 1 }).success).toBe(false)
  })

  it('选项的值不能重复', () => {
    const options = [
      { value: 'a', label: 'A' },
      { value: 'a', label: 'B' },
    ]
    expect(SettingInput.safeParse({ type: 'enum', options }).success).toBe(false)
  })
})

describe('SettingDeclaration', () => {
  it('默认马上生效', () => {
    const parsed = SettingDeclaration.parse({
      name: 'thumbnails',
      label: '显示缩略图',
      input: { type: 'boolean' },
      default: true,
    })
    expect(parsed.applies).toBe('now')
    expect(parsed.group).toBeUndefined()
  })

  it('分组可选，写了就不能是空的或超长', () => {
    const base = { name: 'thumbnails', label: '显示缩略图', input: { type: 'boolean' }, default: true }
    expect(SettingDeclaration.parse({ ...base, group: ' 时间线 ' }).group).toBe('时间线')
    expect(SettingDeclaration.safeParse({ ...base, group: ' ' }).success).toBe(false)
    expect(SettingDeclaration.safeParse({ ...base, group: 'x'.repeat(33) }).success).toBe(false)
  })

  it('默认值也要合格', () => {
    const result = SettingDeclaration.safeParse({
      name: 'proxyWidth',
      label: '代理的宽度',
      input: { type: 'number', min: 320, max: 3840 },
      default: 100,
    })
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toContain('默认值无效')
  })
})
