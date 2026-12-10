import { describe, expect, it } from 'vitest'
import { bundleProblems, formatProblem, problemsFromMessage, relativeTo } from './bundle-problems.ts'

const root = '/work/video/remotion'

describe('打包失败时找出文件、行号、信息', () => {
  it('esbuild 的语法错误取它自己的位置，列号从 1 数', () => {
    const error = {
      name: 'ModuleBuildError',
      message: `Module build failed (from ./node_modules/@remotion/bundler/dist/esbuild-loader/index.js):\nError: Transform failed with 1 error:\n${root}/src/Root.tsx:12:4: ERROR: Expected ")" but found "<"`,
      module: { resource: `${root}/src/Root.tsx` },
      error: {
        errors: [
          {
            text: 'Expected ")" but found "<"',
            location: { file: `${root}/src/Root.tsx`, line: 12, column: 4, lineText: '    <Foo' },
          },
        ],
      },
    }
    expect(bundleProblems([error], root)).toEqual([
      { file: 'src/Root.tsx', line: 12, column: 5, message: 'Expected ")" but found "<"' },
    ])
  })

  it('找不到模块时取引用它的文件和 webpack 记的位置，路径换成相对的', () => {
    const error = {
      name: 'ModuleNotFoundError',
      message: `Module not found: Error: Can't resolve './Missing' in '${root}/src/intro'`,
      module: { resource: `${root}/src/intro/Film.tsx` },
      loc: { start: { line: 3, column: 0 }, end: { line: 3, column: 30 } },
    }
    expect(bundleProblems([error], root)).toEqual([
      {
        file: 'src/intro/Film.tsx',
        line: 3,
        column: 1,
        message: "Module not found: Error: Can't resolve './Missing' in 'src/intro'",
      },
    ])
  })

  it('没有位置的错误只给信息', () => {
    expect(bundleProblems([{ message: 'boom' }, 'plain'], root)).toEqual([
      { file: null, line: null, column: null, message: 'boom' },
      { file: null, line: null, column: null, message: 'plain' },
    ])
  })

  it('没抓到错误对象时从抛出的信息里读 esbuild 的格式', () => {
    const message = `Transform failed with 1 error:\n${root}/src/a.ts:7:10: ERROR: Unexpected "}"\n`
    expect(problemsFromMessage(message, root)).toEqual([
      { file: 'src/a.ts', line: 7, column: 11, message: 'Unexpected "}"' },
    ])
    expect(problemsFromMessage('You passed src/index.ts as your entry point, but…', root)).toEqual([
      { file: null, line: null, column: null, message: 'You passed src/index.ts as your entry point, but…' },
    ])
  })

  it('工程外的路径保留绝对路径', () => {
    expect(relativeTo(root, '/elsewhere/x.ts')).toBe('/elsewhere/x.ts')
    expect(relativeTo(root, `${root}/src/x.ts`)).toBe('src/x.ts')
  })

  it('写成给助手看的一行', () => {
    expect(formatProblem({ file: 'src/a.ts', line: 7, column: 11, message: 'Unexpected "}"' })).toBe(
      'src/a.ts:7:11 Unexpected "}"',
    )
    expect(formatProblem({ file: 'src/a.ts', line: null, column: null, message: 'x' })).toBe('src/a.ts x')
    expect(formatProblem({ file: null, line: null, column: null, message: 'x' })).toBe('x')
  })
})
