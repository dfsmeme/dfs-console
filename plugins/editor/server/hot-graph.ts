import path from 'node:path'

export interface GraphModule {
  id: string | null
  url: string
  importedModules: Set<GraphModule>
}

export interface ModuleGraphLike {
  getModuleById(id: string): GraphModule | undefined
  idToModuleMap: Map<string, GraphModule>
}

function within(file: string, dir: string) {
  const relative = path.relative(dir, file)
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
}

export function unreachableModules(graph: ModuleGraphLike, entryFile: string, codeDir: string): GraphModule[] {
  const entry = graph.getModuleById(entryFile)
  if (!entry) return []
  const reached = new Set<GraphModule>([entry])
  const queue = [entry]
  for (let next = queue.pop(); next; next = queue.pop()) {
    for (const imported of next.importedModules) {
      if (reached.has(imported)) continue
      reached.add(imported)
      queue.push(imported)
    }
  }
  const lost: GraphModule[] = []
  for (const [id, mod] of graph.idToModuleMap) {
    const file = id.split('?')[0] as string
    if (reached.has(mod) || !within(file, codeDir) || file.split(path.sep).includes('node_modules')) continue
    lost.push(mod)
  }
  return lost.sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0))
}

export class UnreachableModules {
  readonly #pruned = new Set<GraphModule>()
  readonly #graph: () => ModuleGraphLike | null
  readonly #entryFile: string
  readonly #codeDir: string
  readonly #invalidate: (mod: GraphModule) => void

  constructor(
    graph: () => ModuleGraphLike | null,
    entryFile: string,
    codeDir: string,
    invalidate: (mod: GraphModule) => void,
  ) {
    this.#graph = graph
    this.#entryFile = entryFile
    this.#codeDir = codeDir
    this.#invalidate = invalidate
  }

  list() {
    const graph = this.#graph()
    if (!graph) return []
    const lost = unreachableModules(graph, this.#entryFile, this.#codeDir)
    const now = new Set(lost)
    for (const mod of this.#pruned) if (!now.has(mod)) this.#pruned.delete(mod)
    for (const mod of lost) {
      if (this.#pruned.has(mod)) continue
      this.#pruned.add(mod)
      this.#invalidate(mod)
    }
    return lost.map((mod) => mod.url)
  }
}
