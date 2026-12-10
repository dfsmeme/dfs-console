import { createElement } from 'react'
import { jsxDEV as reactJsxDEV } from 'react/jsx-dev-runtime'
import { describe, expect, it } from 'vitest'
import { Fragment, jsxDEV } from './jsx-dev-runtime'
import { recordSource, sourceOf } from './sources'

const source = { fileName: '/work/video/remotion/src/hook.tsx', lineNumber: 383, columnNumber: 11 }

describe('记下 JSX 的代码位置', () => {
  it('元素和 React 自己的 jsxDEV 给的一样，位置按 props 记下', () => {
    const props = { style: { fontSize: 72 }, children: '投流' }
    const ours = jsxDEV('span', props, undefined, false, source, undefined)
    const theirs = reactJsxDEV('span', props, undefined, false, source, undefined)
    expect(ours.type).toBe(theirs.type)
    expect(ours.props).toEqual(theirs.props)
    expect(ours.key).toBe(theirs.key)
    expect(sourceOf(ours.props)).toEqual(source)
  })

  it('带 key 的元素也记得上（React 另建 props 对象）', () => {
    const element = jsxDEV('div', { id: 'a' }, 'k', false, source, undefined)
    expect(element.key).toBe('k')
    expect(sourceOf(element.props)).toEqual(source)
  })

  it('Fragment 原样导出', () => {
    expect(Fragment).toBe(Symbol.for('react.fragment'))
  })

  it('没有位置、位置格式不对、不是 JSX 建的元素都查不到', () => {
    expect(sourceOf(jsxDEV('i', {}, undefined, false, undefined, undefined).props)).toBeNull()
    const props = {}
    recordSource(props, { fileName: 1, lineNumber: 2 })
    expect(sourceOf(props)).toBeNull()
    expect(sourceOf(createElement('b').props)).toBeNull()
    expect(sourceOf(null)).toBeNull()
  })

  it('没给列号时记成第 1 列', () => {
    const props = {}
    recordSource(props, { fileName: '/a.tsx', lineNumber: 3 })
    expect(sourceOf(props)).toEqual({ fileName: '/a.tsx', lineNumber: 3, columnNumber: 1 })
  })
})
