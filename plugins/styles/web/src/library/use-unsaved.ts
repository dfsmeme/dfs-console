import { useEffect } from 'react'
import { setLeaveGuard } from '@/lib/view-state'

export function useUnsaved(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return
    setLeaveGuard(() => true)
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => {
      setLeaveGuard(null)
      window.removeEventListener('beforeunload', warn)
    }
  }, [dirty])
}
