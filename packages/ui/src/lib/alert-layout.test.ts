import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { compile } from 'tailwindcss'
import tailwindIndex from 'tailwindcss/index.css?raw'
import { describe, expect, it } from 'vitest'
import { Alert, AlertAction, AlertDescription, AlertTitle } from '../components/ui/alert'
import layoutCss from '../plugin-layout.css?raw'

const ACTION_PROPS = ['grid-column-start', 'grid-row-start', 'grid-row-end', 'align-self', 'margin-top']

function classesOf(slot: string) {
  const html = renderToStaticMarkup(
    createElement(
      Alert,
      { className: '@container/alert' },
      createElement('svg'),
      createElement(AlertTitle, null, 't'),
      createElement(AlertDescription, null, 'd'),
      createElement(AlertAction, null, 'a'),
    ),
  )
  const match = html.match(new RegExp(`class="([^"]*)" data-slot="${slot}"`))
  return (match?.[1] ?? '').replaceAll('&amp;', '&').split(/\s+/).filter(Boolean)
}

async function buildCss(extra: string, candidates: string[]) {
  const compiler = await compile(`@import "tailwindcss";\n${extra}`, {
    loadStylesheet: async (id) => ({ path: id, base: '', content: id === 'tailwindcss' ? tailwindIndex : '' }),
  })
  return compiler.build(candidates)
}

type Rule = { at: string; selector: string; props: Record<string, string>; index: number }

function rulesOf(css: string): Rule[] {
  const rules: Rule[] = []
  const stack: string[] = []
  let buffer = ''
  for (const char of css) {
    if (char === '{') {
      stack.push(buffer.trim())
      buffer = ''
    } else if (char === '}') {
      const head = stack.pop() ?? ''
      const body = buffer.trim()
      if (body.includes(':') && !head.startsWith('@')) {
        const props = Object.fromEntries(
          body
            .split(';')
            .map((part) => part.split(':').map((side) => side.trim()))
            .filter((pair) => pair.length === 2 && pair[0]),
        )
        const at = stack.filter((part) => part.startsWith('@')).join(' ')
        const selector = [...stack.filter((part) => !part.startsWith('@')), head].join(' ')
        rules.push({ at, selector, props, index: rules.length })
      }
      buffer = ''
    } else buffer += char
  }
  return rules
}

function specificity(selector: string) {
  const plain = selector.replace(/\\./g, 'x').replace(/:where\([^)]*\)/g, '')
  const classes = (plain.match(/[.[]/g) ?? []).length + (plain.match(/:(?!:)[\w-]+/g) ?? []).length
  const types = (plain.match(/(^|[\s~>+])[a-z][\w-]*/g) ?? []).length
  return classes * 100 + types
}

describe('提示条声明 @container/alert 时按自己的宽度排', () => {
  it('说明和标题带 min-w-0，长网址不把这一列撑出提示条', () => {
    expect(classesOf('alert-description')).toContain('min-w-0')
    expect(classesOf('alert-title')).toContain('min-w-0')
  })

  for (const [name, extra] of [
    ['工作台（sm 看窗口宽度）', '@theme { --breakpoint-sm: 48rem; }'],
    ['插件页面（sm 认布局）', layoutCss],
  ] as const) {
    it(`${name}：窄于 24rem 时按钮换到说明下面，盖过 sm 的并排`, async () => {
      const action = classesOf('alert-action')
      const rules = rulesOf(await buildCss(extra, action)).filter(
        (rule) => rule.selector.includes('col-start') || ACTION_PROPS.some((prop) => prop in rule.props),
      )
      const narrow = rules.filter((rule) => rule.selector.includes('alert\\:'))
      const wide = rules.filter((rule) => rule.selector.includes('.sm\\:'))
      expect(narrow.length).toBeGreaterThan(0)
      for (const rule of narrow) expect(rule.at).toMatch(/@container alert (not \(width >= 24rem\)|\(width < 24rem\))/)
      for (const rule of wide) {
        for (const prop of Object.keys(rule.props)) {
          const override = narrow.filter(
            (candidate) =>
              prop in candidate.props &&
              (specificity(candidate.selector) > specificity(rule.selector) ||
                (specificity(candidate.selector) === specificity(rule.selector) && candidate.index > rule.index)),
          )
          expect(override.length, `${rule.selector} 的 ${prop}`).toBeGreaterThan(0)
        }
      }
    })
  }
})
