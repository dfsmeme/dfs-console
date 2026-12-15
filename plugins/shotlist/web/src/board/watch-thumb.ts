const PENDING_FALLBACK_S = 3
const FAILED_FIRST_MS = 3000
const FAILED_MAX_MS = 30_000

interface ThumbListener {
  live: () => void
  image: (blob: Blob) => void
}

export function watchThumb(source: string, { live, image }: ThumbListener) {
  const abort = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  let failures = 0

  const askIn = (ms: number) => {
    timer = setTimeout(() => void ask(), ms)
  }

  const ask = async () => {
    try {
      const res = await fetch(source, { signal: abort.signal })
      if (res.status === 200) {
        const blob = await res.blob()
        if (!abort.signal.aborted) image(blob)
        return
      }
      if (res.status >= 500) throw new Error(`HTTP ${res.status}`)
      live()
      failures = 0
      if (res.status === 202) askIn((Number(res.headers.get('retry-after')) || PENDING_FALLBACK_S) * 1000)
    } catch {
      if (abort.signal.aborted) return
      live()
      askIn(Math.min(FAILED_MAX_MS, FAILED_FIRST_MS * 2 ** failures))
      failures += 1
    }
  }

  void ask()
  return () => {
    abort.abort()
    clearTimeout(timer)
  }
}
