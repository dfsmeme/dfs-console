export interface Throttled {
  call(): void
  cancel(): void
}

export function throttle(run: () => void, intervalMs: number): Throttled {
  let timer: ReturnType<typeof setTimeout> | null = null
  let pending = false
  const tick = () => {
    if (!pending) {
      timer = null
      return
    }
    pending = false
    run()
    timer = setTimeout(tick, intervalMs)
  }
  return {
    call() {
      if (intervalMs <= 0) return run()
      if (timer) {
        pending = true
        return
      }
      run()
      timer = setTimeout(tick, intervalMs)
    },
    cancel() {
      if (timer) clearTimeout(timer)
      timer = null
      pending = false
    },
  }
}
