import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { systemdRun } from '../service/systemd.ts'
import type { ServerLayout } from './layout.ts'
import { isOpen, readSwitch, type SwitchRecord } from './switch-record.ts'
import { lockHolder } from './update-lock.ts'

export const ORPHAN_POLL_MS = 10_000
const ORPHAN_POLLS = 2

export function resumerCommand(layout: ServerLayout, record: SwitchRecord) {
  const old = join(layout.prefix, 'versions', record.fromDir, 'bin', 'dfs-console')
  const command = existsSync(old) ? old : join(layout.packageRoot, 'bin', 'dfs-console')
  return [command, 'update', '--resume', '--prefix', layout.prefix]
}

export function watchOrphanSwitch(options: {
  layout: ServerLayout
  log: (line: string) => void
  spawn?: (unit: string, command: string[]) => Promise<{ ok: boolean; out: string }>
  intervalMs?: number
}) {
  const spawn = options.spawn ?? systemdRun
  let missing = 0
  let spawned: string | null = null
  const tick = async () => {
    const record = readSwitch(options.layout.switchFile)
    if (!record || !isOpen(record) || record.step === 'recovery' || lockHolder(options.layout.lockFile)) {
      missing = 0
      return
    }
    missing += 1
    const key = `${record.id}:${record.step}`
    if (missing < ORPHAN_POLLS || spawned === key) return
    spawned = key
    const unit = `${options.layout.unit}-resume-${record.id}-${Date.now().toString(36)}`
    const result = await spawn(unit, resumerCommand(options.layout, record))
    if (!result.ok) options.log(result.out)
  }
  const timer = setInterval(
    () => void tick().catch((error) => options.log((error as Error).message)),
    options.intervalMs ?? ORPHAN_POLL_MS,
  )
  timer.unref()
  return { stop: () => clearInterval(timer), tick }
}
