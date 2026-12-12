import { Progress, ProgressIndicator, ProgressTrack } from '@dfs/ui/components/ui/progress'

export type ProgressTone = 'primary' | 'success' | 'warning'

const TONES: Record<ProgressTone, string> = {
  primary: 'bg-primary',
  success: 'bg-success',
  warning: 'bg-warning',
}

export function ProgressLine({
  value,
  tone = 'primary',
  label,
  className,
}: {
  value: number
  tone?: ProgressTone
  label?: string
  className?: string
}) {
  const percent = Math.round(Math.max(0, Math.min(1, value)) * 100)
  return (
    <Progress value={percent} aria-label={label} className={className} data-tone={tone}>
      <ProgressTrack>
        <ProgressIndicator className={TONES[tone]} />
      </ProgressTrack>
    </Progress>
  )
}
