export class VersionChain {
  readonly #next = new Map<string, number>()

  advance(target: string, from: number, to: number) {
    if (to > from) this.#next.set(`${target}@${from}`, to)
  }

  latest(target: string, version: number) {
    let current = version
    for (;;) {
      const next = this.#next.get(`${target}@${current}`)
      if (next === undefined) return current
      current = next
    }
  }
}
