import { Badge, type BadgeProps } from '@dfs/ui/components/ui/badge'

export type Tone = 'muted' | 'info' | 'warning' | 'danger' | 'success'

const BADGE_VARIANT = {
  muted: 'secondary',
  info: 'info',
  warning: 'warning',
  danger: 'error',
  success: 'success',
} as const satisfies Record<Tone, BadgeProps['variant']>

export const TONE_TEXT: Record<Tone, string> = {
  muted: 'text-muted-foreground',
  info: 'text-info-foreground',
  warning: 'text-warning-foreground',
  danger: 'text-destructive-foreground',
  success: 'text-success-foreground',
}

export function ToneBadge({ tone = 'muted', ...props }: Omit<BadgeProps, 'variant'> & { tone?: Tone }) {
  return <Badge variant={BADGE_VARIANT[tone]} {...props} />
}
