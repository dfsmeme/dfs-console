import { type RefObject, useLayoutEffect } from 'react'

const LIFT = '--toast-lift'

export function useToastLift(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const { style } = document.documentElement
    const observer = new ResizeObserver(() => style.setProperty(LIFT, `${element.offsetHeight}px`))
    observer.observe(element)
    return () => {
      observer.disconnect()
      style.removeProperty(LIFT)
    }
  }, [ref])
}
