import { createHash } from 'node:crypto'

export const RECOVERY_HEADER = 'x-dfs-recovery'

export function recoveryTag(id: string, instanceId: string) {
  return createHash('sha256')
    .update(JSON.stringify([id, instanceId]))
    .digest('hex')
}
