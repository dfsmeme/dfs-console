import { describe, expect, it } from 'vitest'
import { relativeDir } from './paths'

describe('relativeDir', () => {
  it('写成相对工程根目录的路径', () => {
    expect(relativeDir('/home/a/901', '/home/a/901/remotion')).toBe('remotion')
    expect(relativeDir('/home/a/901/', '/home/a/901/remotion/')).toBe('remotion')
  })

  it('就是根目录时返回空', () => {
    expect(relativeDir('/home/a/901', '/home/a/901')).toBe('')
  })

  it('不在根目录下时原样返回', () => {
    expect(relativeDir('/home/a/901', '/home/a/9010/remotion')).toBe('/home/a/9010/remotion')
  })
})
