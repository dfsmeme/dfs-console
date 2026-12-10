import { describe, expect, it } from 'vitest'
import { displayPath, readableMessage, toCompileError } from './compile-errors'

describe('编译错误', () => {
  it('取 loc 的文件、行、列，去掉查询参数', () => {
    const error = toCompileError({
      message: 'Unexpected token',
      id: '/tmp/root/003_test/remotion/src/Root.tsx?t=1',
      frame: '\n15 |   <>\n   |    ^\n',
      loc: { file: '/tmp/root/003_test/remotion/src/Root.tsx', line: 15, column: 4 },
    })
    expect(error).toEqual({
      key: '/tmp/root/003_test/remotion/src/Root.tsx',
      file: '/tmp/root/003_test/remotion/src/Root.tsx',
      line: 15,
      column: 4,
      message: 'Unexpected token',
      frame: '15 |   <>\n   |    ^',
    })
  })

  it('oxc 的语法错误没有 loc，从信息里的位置取行号', () => {
    const message = [
      'Transform failed with 1 error:',
      '',
      "[PARSE_ERROR] Expected corresponding JSX closing tag for 'div'.",
      '    ╭─[ ../../tmp/root/003_test/remotion/src/chapters/example.tsx:37:3 ]',
      '    │',
      ' 30 │   <><div>',
    ].join('\n')
    expect(
      toCompileError({ message, id: '/tmp/root/003_test/remotion/src/chapters/example.tsx', frame: '' }),
    ).toMatchObject({ file: '/tmp/root/003_test/remotion/src/chapters/example.tsx', line: 37, column: 3, frame: null })
  })

  it('没有 loc 时用 id，没有文件时按信息区分', () => {
    expect(toCompileError({ message: 'x', id: '/a/b.ts?import' })).toMatchObject({ file: '/a/b.ts', line: null })
    expect(toCompileError({ message: 'boom', frame: '  ' })).toMatchObject({ key: 'boom', file: null, frame: null })
  })

  it('工程里的文件显示相对路径', () => {
    expect(displayPath('/tmp/root/003_test/remotion/src/Root.tsx', '/tmp/root/003_test')).toBe('remotion/src/Root.tsx')
    expect(displayPath('/elsewhere/x.ts', '/tmp/root/003_test')).toBe('/elsewhere/x.ts')
  })

  it('信息里 Vite 写的相对路径换成工程里的路径', () => {
    const file = '/tmp/root/003_test/remotion/src/chapters/example.tsx'
    expect(
      readableMessage(
        'Failed to resolve import "./nope" from "../../../../tmp/root/003_test/remotion/src/chapters/example.tsx". Does the file exist?',
        file,
        '/tmp/root/003_test',
      ),
    ).toBe('Failed to resolve import "./nope" from "remotion/src/chapters/example.tsx". Does the file exist?')
    expect(
      readableMessage(
        '╭─[ ../../tmp/root/003_test/remotion/src/chapters/example.tsx:36:3 ]',
        file,
        '/tmp/root/003_test',
      ),
    ).toBe('╭─[ remotion/src/chapters/example.tsx:36:3 ]')
    expect(readableMessage('see ../../other.ts', file, '/tmp/root/003_test')).toBe('see ../../other.ts')
  })
})
