import { useCallback, useEffect, useRef, useState } from 'react'
import { requestSandboxPass } from '@/lib/api'

export const RENEW_MS = 2 * 60 * 1000

export function useSandboxPass(slug: string) {
  const [path, setPath] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const pass = useRef<string | null>(null)
  const renew = useCallback(async () => {
    try {
      const issued = await requestSandboxPass(slug, pass.current)
      pass.current = issued.pass
      setPath(issued.path)
      setError(null)
    } catch (cause) {
      if (pass.current === null) setError(cause)
    }
  }, [slug])
  useEffect(() => {
    void renew()
    const timer = setInterval(() => void renew(), RENEW_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void renew()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [renew])
  return { path, error, retry: renew }
}
