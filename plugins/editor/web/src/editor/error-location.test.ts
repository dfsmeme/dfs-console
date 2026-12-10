import { transformWithOxc } from 'vite'
import { describe, expect, it } from 'vitest'
import {
  codeFrame,
  filePathOf,
  inlineSourceMap,
  locateError,
  originalPosition,
  parseStack,
  projectFrame,
} from './error-location'

const REPO = '/home/u/videos/901_demo'
const MAP_COMMENT = ['//', '# sourceMappingURL=data:application/json;base64,'].join('')
const BASE = 'http://127.0.0.1:5241/projects/p1/plugins/editor/@fs'

const SOURCE = [
  "import {camKeys} from '../kit';",
  "import {W} from '../timeline';",
  '',
  'type Step = {at: number};',
  "const steps = (): Step[] => [{at: W('a2', 'Token')}];",
  "export const TRACK = camKeys('tokenizer', steps);",
].join('\n')

function stackOf(rows: string[]) {
  return ['Error: 第 a2 句里没有「Token」', ...rows.map((row) => `    at ${row}`)].join('\n')
}

describe('error location', () => {
  it('reads the frames of a Chrome stack and the file behind a Vite module address', () => {
    const frames = parseStack(
      stackOf([
        `W (${BASE}${REPO}/remotion/src/timeline.ts?t=17:58:20)`,
        `${BASE}${REPO}/remotion/src/chapters/tokenizer.tsx?t=17:28:6`,
      ]),
    )
    expect(frames).toEqual([
      { url: `${BASE}${REPO}/remotion/src/timeline.ts?t=17`, line: 58, column: 20 },
      { url: `${BASE}${REPO}/remotion/src/chapters/tokenizer.tsx?t=17`, line: 28, column: 6 },
    ])
    expect(filePathOf(frames[1]?.url as string)).toBe(`${REPO}/remotion/src/chapters/tokenizer.tsx`)
    expect(filePathOf('http://127.0.0.1:5241/src/editor/editor.tsx')).toBeNull()
  })

  it('points at the project file that called into the runtime, not the runtime itself', () => {
    const frames = parseStack(
      stackOf([
        `W (${BASE}${REPO}/remotion/src/timeline.ts?t=1:58:20)`,
        `timed (${BASE}${REPO}/remotion/src/kit/cam.ts:229:48)`,
        `${BASE}${REPO}/remotion/src/chapters/tokenizer.tsx?t=1:28:6`,
        `${BASE}${REPO}/remotion/node_modules/remotion/dist/x.js:1:1`,
      ]),
    )
    expect(projectFrame(frames, REPO)?.rel).toBe('remotion/src/chapters/tokenizer.tsx')
    expect(projectFrame(frames.slice(0, 2), REPO)?.rel).toBe('remotion/src/timeline.ts')
    expect(projectFrame([], REPO)).toBeNull()
  })

  it('maps a position in the code Vite served back to the line in the source file', async () => {
    const result = await transformWithOxc(SOURCE, 'tokenizer.tsx', { sourcemap: true })
    if (!result.map) throw new Error('oxc 没给 source map')
    const served = `const __pad = 1;\n${result.code}\n${MAP_COMMENT}${Buffer.from(
      JSON.stringify({ ...result.map, mappings: `;${result.map.mappings}`, sourcesContent: [SOURCE] }),
    ).toString('base64')}\n`
    const generated = served.split('\n')
    const line = generated.findIndex((row) => row.includes('W(')) + 1
    const column = (generated[line - 1] as string).indexOf('W(') + 1
    const map = inlineSourceMap(served)
    expect(map).not.toBeNull()
    expect(originalPosition(map as NonNullable<typeof map>, line, column)).toMatchObject({ line: 5 })

    const error = new Error('第 a2 句里没有「Token」')
    error.stack = stackOf([`${BASE}${REPO}/remotion/src/chapters/tokenizer.tsx?t=9:${line}:${column}`])
    const location = await locateError(error, REPO, async () => served)
    expect(location).toMatchObject({ file: 'remotion/src/chapters/tokenizer.tsx', line: 5 })
    expect(location?.frame).toContain("> 5 | const steps = (): Step[] => [{at: W('a2', 'Token')}];")
  })

  it('falls back to the served position when the module has no source map', async () => {
    const error = new Error('boom')
    error.stack = stackOf([`${BASE}${REPO}/remotion/src/Main.tsx:12:3`])
    expect(await locateError(error, REPO, async () => 'export {}')).toEqual({
      file: 'remotion/src/Main.tsx',
      line: 12,
      column: 3,
      frame: null,
    })
    expect(await locateError('not an error', REPO, async () => null)).toBeNull()
  })

  it('draws a code frame around the line with a caret under the column', () => {
    expect(codeFrame('a\nb\nconst x = W()\nd\ne', 3, 11)).toBe(
      ['  1 | a', '  2 | b', '> 3 | const x = W()', '    |           ^', '  4 | d'].join('\n'),
    )
  })
})
