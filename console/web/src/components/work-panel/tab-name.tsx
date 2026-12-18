import { cn } from '@dfs/ui/lib/utils'
import { type ComponentProps, useLayoutEffect, useRef, useState } from 'react'
import { fitName, tabNameParts } from '@/lib/work-panel'

let canvas: HTMLCanvasElement | null = null

function measurer(element: HTMLElement) {
  canvas ??= document.createElement('canvas')
  const context = canvas.getContext('2d')
  const style = getComputedStyle(element)
  if (context) context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  return (text: string) => context?.measureText(text).width ?? 0
}

function MiddleEllipsis({
  label,
  head,
  tail,
  className,
  ...props
}: ComponentProps<'span'> & { label: string; head: string; tail: string }) {
  const box = useRef<HTMLSpanElement>(null)
  const [shown, setShown] = useState({ head, tail })
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    let live = true
    const refit = () => {
      if (!live) return
      const measure = measurer(element)
      setShown(fitName(head, tail, element.clientWidth, measure))
    }
    refit()
    const observer = new ResizeObserver(refit)
    observer.observe(element)
    void document.fonts?.ready.then(refit)
    return () => {
      live = false
      observer.disconnect()
    }
  }, [head, tail])
  return (
    <span ref={box} className={cn('relative flex min-w-0 overflow-hidden', className)} {...props}>
      <span className="sr-only">{label}</span>
      <span aria-hidden="true" className="invisible min-w-0 truncate">
        {head}
      </span>
      <span aria-hidden="true" className="invisible shrink-0 whitespace-nowrap">
        {tail}
      </span>
      <span aria-hidden="true" className="absolute inset-y-0 start-0 whitespace-nowrap">
        {shown.head}
        {shown.tail}
      </span>
    </span>
  )
}

export function TabName({ label, className, ...props }: ComponentProps<'span'> & { label: string }) {
  const parts = tabNameParts(label)
  if (parts)
    return <MiddleEllipsis label={label} head={parts.head} tail={parts.tail} className={className} {...props} />
  return (
    <span className={cn('truncate', className)} {...props}>
      {label}
    </span>
  )
}
