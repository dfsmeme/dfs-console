import { describe, expect, it } from 'vitest'
import { changedFilesHeading, pathParts } from './path-parts'

describe('pathParts', () => {
  it('分成目录和文件名，省略只省目录那段', () => {
    expect(pathParts('remotion/src/chapters/example.tsx')).toEqual({
      head: 'remotion/src/chapters/',
      tail: 'example.tsx',
    })
  })

  it('没有目录的只有文件名', () => {
    expect(pathParts('console.json')).toEqual({ head: '', tail: 'console.json' })
  })

  it('工程外的绝对路径照样分', () => {
    expect(pathParts('/home/me/notes/a.md')).toEqual({ head: '/home/me/notes/', tail: 'a.md' })
  })
})

describe('changedFilesHeading', () => {
  it('一个文件写它的路径', () => {
    expect(changedFilesHeading(['remotion/src/a.tsx'])).toEqual({
      first: 'remotion/src/a.tsx',
      more: 0,
      full: 'remotion/src/a.tsx',
    })
  })

  it('几个文件写第一个和还有几个，悬停列全', () => {
    expect(changedFilesHeading(['a/b.tsx', 'c.json', 'd/e.ts'])).toEqual({
      first: 'a/b.tsx',
      more: 2,
      full: 'a/b.tsx\nc.json\nd/e.ts',
    })
  })
})
