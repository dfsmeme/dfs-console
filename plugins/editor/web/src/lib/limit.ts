import { copyOf } from '@dfs/contracts'
import { limitCopy } from '../copy/lib/limit'
export function abortError() {
  return new DOMException(copyOf(limitCopy).canceled, 'AbortError')
}

export function createLimiter(concurrency: number) {
  let active = 0
  const queue: (() => void)[] = []
  const next = () => {
    while (active < concurrency && queue.length > 0) {
      const run = queue.shift()
      if (!run) return
      active += 1
      run()
    }
  }
  return function limit<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      queue.push(() => {
        const started = signal?.aborted ? Promise.reject(abortError()) : task()
        started.then(resolve, reject).finally(() => {
          active -= 1
          next()
        })
      })
      next()
    })
  }
}
