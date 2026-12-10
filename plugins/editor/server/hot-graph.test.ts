import { describe, expect, it } from 'vitest'
import { type GraphModule, UnreachableModules, unreachableModules } from './hot-graph.ts'

function graph(edges: Record<string, string[]>) {
  const modules = new Map<string, GraphModule>()
  const get = (id: string) => {
    let mod = modules.get(id)
    if (!mod) {
      mod = { id, url: `/@fs${id}`, importedModules: new Set() }
      modules.set(id, mod)
    }
    return mod
  }
  for (const [from, to] of Object.entries(edges)) for (const id of to) get(from).importedModules.add(get(id))
  return { getModuleById: (id: string) => modules.get(id), idToModuleMap: modules }
}

const SRC = '/repo/remotion/src'

describe('unreachableModules', () => {
  it('lists project modules the entry no longer reaches, even ones that import themselves', () => {
    const modules = graph({
      [`${SRC}/index.ts`]: [`${SRC}/Root.tsx`],
      [`${SRC}/Root.tsx`]: [`${SRC}/Main.tsx`],
      [`${SRC}/Main.tsx`]: [`${SRC}/chapters/a.tsx`, '/repo/remotion/node_modules/remotion/index.js'],
      [`${SRC}/chapters/a.tsx`]: [`${SRC}/chapters/a.tsx`, `${SRC}/timeline.ts`],
      [`${SRC}/chapters/old.tsx`]: [`${SRC}/chapters/old.tsx`, `${SRC}/timeline.ts`],
      '/editor/web/src/main.tsx': ['/editor/web/src/App.tsx'],
    })
    expect(unreachableModules(modules, `${SRC}/index.ts`, SRC).map((mod) => mod.url)).toEqual([
      `/@fs${SRC}/chapters/old.tsx`,
    ])
  })

  it('invalidates a module once when it drops out, so importing it again runs it again', () => {
    const modules = graph({
      [`${SRC}/index.ts`]: [`${SRC}/Main.tsx`],
      [`${SRC}/chapters/old.tsx`]: [`${SRC}/chapters/old.tsx`],
    })
    const invalidated: string[] = []
    const lost = new UnreachableModules(
      () => modules,
      `${SRC}/index.ts`,
      SRC,
      (mod) => invalidated.push(mod.url),
    )
    expect(lost.list()).toEqual([`/@fs${SRC}/chapters/old.tsx`])
    expect(lost.list()).toEqual([`/@fs${SRC}/chapters/old.tsx`])
    expect(invalidated).toEqual([`/@fs${SRC}/chapters/old.tsx`])
    modules
      .getModuleById(`${SRC}/Main.tsx`)
      ?.importedModules.add(modules.getModuleById(`${SRC}/chapters/old.tsx`) as GraphModule)
    expect(lost.list()).toEqual([])
    modules.getModuleById(`${SRC}/Main.tsx`)?.importedModules.clear()
    expect(lost.list()).toEqual([`/@fs${SRC}/chapters/old.tsx`])
    expect(invalidated).toHaveLength(2)
  })

  it('says nothing before the entry was loaded', () => {
    expect(unreachableModules(graph({ [`${SRC}/a.tsx`]: [] }), `${SRC}/index.ts`, SRC)).toEqual([])
  })
})
