import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { downsamplePeaks } from '@/lib/peaks'
import { waveformCopy } from '../copy/components/waveform'

export function Waveform({
  peaks,
  bars,
  progress = null,
  className,
}: {
  peaks: number[]
  bars: number
  progress?: number | null
  className?: string
}) {
  const copy = useCopy(waveformCopy)

  const values = downsamplePeaks(peaks, bars)
  const max = Math.max(0.0001, ...values)
  const width = values.length * 3
  const playedBars = (progress ?? 0) * values.length
  const columns = values.map((value, position) => ({
    x: position * 3,
    height: Math.max(2, (value / max) * 96),
    played: progress !== null && position < playedBars,
  }))
  return (
    <svg
      viewBox={`0 0 ${width} 100`}
      preserveAspectRatio="none"
      role="img"
      aria-label={copy.waveform}
      className={cn('block w-full', className)}
    >
      {columns.map((column) => (
        <rect
          key={column.x}
          x={column.x}
          y={50 - column.height / 2}
          width={2}
          height={column.height}
          rx={1}
          className={column.played ? 'fill-kind-audio' : 'fill-kind-audio/35'}
        />
      ))}
    </svg>
  )
}
