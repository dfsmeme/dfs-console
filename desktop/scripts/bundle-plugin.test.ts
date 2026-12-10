import { describe, expect, it } from 'vitest'
import { compiledCommand, outputOf, rewriteUrls } from './bundle-plugin.ts'

const plugin = '/p'

describe('compiledCommand', () => {
  it('runs the compiled entry with node', () => {
    expect(compiledCommand(['tsx', 'server/launch.ts', '--port', '{port}'])).toEqual([
      'node',
      'dist-server/launch.js',
      '--port',
      '{port}',
    ])
  })

  it('keeps commands that are not tsx', () => {
    expect(compiledCommand(['python3', 'x.py'])).toEqual(['python3', 'x.py'])
  })
})

describe('rewriteUrls', () => {
  const entryOut = outputOf(plugin, '/p/server/main.ts')

  it('points workers at their compiled files and reports them', () => {
    const found: string[] = []
    const text = "const W = new URL('./worker.ts', import.meta.url)"
    expect(rewriteUrls(plugin, '/p/server/frames/grabber.ts', entryOut, text, (w) => found.push(w))).toBe(
      "const W = new URL('./frames/worker.js', import.meta.url)",
    )
    expect(found).toEqual(['/p/server/frames/worker.ts'])
  })

  it('keeps files outside the server folder reachable from the bundle', () => {
    const text = "new URL('../../bench/', import.meta.url); new URL('../../manifest.json', import.meta.url)"
    expect(rewriteUrls(plugin, '/p/server/effects/bench.ts', entryOut, text)).toBe(
      "new URL('../bench/', import.meta.url); new URL('../manifest.json', import.meta.url)",
    )
  })

  it('keeps the plugin folder as a directory', () => {
    expect(rewriteUrls(plugin, '/p/server/main.ts', entryOut, "new URL('..', import.meta.url)")).toBe(
      "new URL('../', import.meta.url)",
    )
  })
})
