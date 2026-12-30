import { describe, expect, it } from 'vitest'

const tsx = {
  'packages/ui': import.meta.glob<string>('../**/*.tsx', { query: '?raw', import: 'default', eager: true }),
  console: import.meta.glob<string>('../../../../console/web/src/**/*.tsx', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
  assets: import.meta.glob<string>('../../../../plugins/assets/web/src/**/*.tsx', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
  styles: import.meta.glob<string>('../../../../plugins/styles/web/src/**/*.tsx', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
}
const all = {
  editor: import.meta.glob<string>(
    ['../../../../plugins/editor/web/src/**/*.{ts,tsx,css}', '!../../../../plugins/editor/web/src/**/*.test.ts'],
    { query: '?raw', import: 'default', eager: true },
  ),
  storyboard: import.meta.glob<string>(
    [
      '../../../../plugins/storyboard/web/src/**/*.{ts,tsx,css}',
      '!../../../../plugins/storyboard/web/src/**/*.test.ts',
    ],
    { query: '?raw', import: 'default', eager: true },
  ),
}
const css = import.meta.glob<string>('../theme.css', { query: '?raw', import: 'default', eager: true })['../theme.css']

const withoutLineComments = (source: string) => source.replace(/\/\/.*$/gm, '')
const withoutComments = (source: string) => withoutLineComments(source.replace(/\/\*[\s\S]*?\*\//g, ''))

describe('说明文字按顺序折行', () => {
  it.each(Object.entries(tsx))('%s 的界面里不带 text-balance、text-pretty', (_, sources) => {
    expect(Object.keys(sources).length).toBeGreaterThan(5)
    for (const [path, source] of Object.entries(sources)) {
      expect(withoutLineComments(source), path).not.toMatch(/\btext-(balance|pretty)\b/)
    }
  })

  it.each(Object.entries(all))('%s 的代码和样式里不用平衡折行', (_, sources) => {
    expect(Object.keys(sources).length).toBeGreaterThan(20)
    for (const [path, source] of Object.entries(sources)) {
      expect(withoutComments(source), path).not.toMatch(
        /\btext-(balance|pretty)\b|text-wrap(-style)?:\s*(balance|pretty)/,
      )
    }
  })

  it('coss 的提示条、空状态、弹框、弹出层的标题和说明在主题里统一只在标点和空格处折', () => {
    const rule = css.match(/:where\(([^)]*)\)\s*\{\s*@apply break-keep wrap-break-word;/)
    expect(rule).not.toBeNull()
    for (const part of ['alert', 'empty', 'dialog', 'alert-dialog', 'sheet', 'popover']) {
      for (const slot of ['title', 'description']) expect(rule?.[1]).toContain(`[data-slot="${part}-${slot}"]`)
    }
  })
})
