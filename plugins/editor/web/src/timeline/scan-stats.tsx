import { Spinner } from '@dfs/ui/components/ui/spinner'
import { ScanSearch } from 'lucide-react'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { type FitTexts, scanProgressTexts, scanStatsTexts, watchFit, widestFitting } from './header-fit'

function Measure({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <span className="absolute top-0 left-0 flex items-center gap-1 whitespace-nowrap">
      {icon}
      {text}
    </span>
  )
}

function FittingStatus({
  icon,
  texts,
  title,
  keepIcon,
  testId,
}: {
  icon: ReactNode
  texts: FitTexts
  title: string
  keepIcon: boolean
  testId: string
}) {
  const slotRef = useRef<HTMLSpanElement>(null)
  const measuresRef = useRef<HTMLSpanElement>(null)
  const [shown, setShown] = useState<number | null>(0)
  useLayoutEffect(() => {
    const slot = slotRef.current
    const measures = measuresRef.current
    if (!slot || !measures) return
    const decide = () =>
      setShown(
        widestFitting(
          [...measures.children].map((child) => child.getBoundingClientRect().width),
          slot.getBoundingClientRect().width,
        ),
      )
    return watchFit([slot, ...measures.children], decide, { ResizeObserver, fonts: document.fonts })
  }, [])
  const text = shown === null ? null : (texts[shown] ?? null)
  return (
    <span ref={slotRef} className="relative flex min-w-0 flex-1 items-center" data-testid={testId}>
      {text || keepIcon ? (
        <span className="flex items-center gap-1 text-muted-foreground" title={title} data-fit-text={shown ?? 'none'}>
          {icon}
          {text}
        </span>
      ) : null}
      <span ref={measuresRef} className="pointer-events-none invisible absolute top-0 left-0" aria-hidden="true">
        <Measure key="full" icon={icon} text={texts[0]} />
        <Measure key="short" icon={icon} text={texts[1]} />
      </span>
    </span>
  )
}

export function ScanStats({ tracks, items }: { tracks: number; items: number }) {
  const texts = scanStatsTexts(tracks, items)
  return (
    <FittingStatus
      icon={<ScanSearch className="size-3.5 shrink-0" />}
      texts={texts}
      title={texts[0]}
      keepIcon={false}
      testId="scan-done"
    />
  )
}

export function ScanProgress({ progress }: { progress: number }) {
  const texts = scanProgressTexts(progress)
  return (
    <FittingStatus
      icon={<Spinner className="size-3.5 shrink-0" />}
      texts={texts}
      title={texts[0]}
      keepIcon
      testId="scan-status"
    />
  )
}
