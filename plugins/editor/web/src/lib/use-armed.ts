import { useArmed as useSharedArmed } from '@dfs/ui/lib/use-armed'
import { armedLabel } from './armed'

export function useArmed(ms?: number) {
  const { armed, arm, disarm, left } = useSharedArmed(ms)
  return { armed, arm, disarm, label: (action: string) => armedLabel(action, left) }
}
