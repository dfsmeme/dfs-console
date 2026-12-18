import { randomUUID } from 'node:crypto'
import { existsSync, unlinkSync } from 'node:fs'
import { copyOf } from '@dfs/contracts'
import { serverUpdateCopy } from '../copy/server-update.ts'
import { type DetachedRun, detachedRun } from '../service/detached-run.ts'
import { type ServerLayout, updateCommand } from './layout.ts'
import { resumeHolder, resumeKey } from './resume-guard.ts'
import { isOpen, readSwitch, type SwitchRecord } from './switch-record.ts'
import { cannotResume } from './switch-target.ts'
import { lockHolder } from './update-lock.ts'

export type ResumeDispatch = 'started' | 'accepted' | 'busy' | 'skipped'

export const ORPHAN_POLL_MS = 10_000

export function resumerCommand(layout: ServerLayout) {
  return [...updateCommand(layout), 'update', '--resume', '--prefix', layout.prefix]
}

export function spawnResumer(layout: ServerLayout, spawn: DetachedRun = detachedRun(layout.platform)) {
  return async (record: SwitchRecord, deferred?: string): Promise<ResumeDispatch> => {
    const unit = `${layout.unit}-resume-${record.id}-${randomUUID()}`
    const copy = copyOf(serverUpdateCopy)
    const result = await spawn(unit, resumerCommand(layout), {
      file: layout.logFile,
      hint: copy.resumeExited,
      lockFile: layout.lockFile,
      switchFile: layout.switchFile,
      key: resumeKey(record),
      deferred,
    })
    if (!result.ok) throw new Error(copy.resumeFailed(result.out))
    if (result.out === 'busy' || result.out === 'skipped' || result.out === 'accepted') return result.out
    return 'started'
  }
}

export function watchOrphanSwitch(options: {
  layout: ServerLayout
  log: (line: string) => void
  spawn?: DetachedRun
  intervalMs?: number
}) {
  const resume = spawnResumer(options.layout, options.spawn)
  let previous: string | null = null
  const submitted = new Set<string>()
  const accepted = new Map<string, string>()
  const collectDeferred = () => {
    for (const [key, file] of accepted) {
      if (!existsSync(file)) continue
      unlinkSync(file)
      accepted.delete(key)
      submitted.delete(key)
    }
  }
  const tick = async () => {
    const last = previous
    previous = null
    collectDeferred()
    const record = readSwitch(options.layout.switchFile)
    if (cannotResume(options.layout, record)) {
      if (!lockHolder(options.layout.lockFile)) {
        const key = record ? resumeKey(record) : 'unreadable'
        if (!submitted.has(key)) {
          submitted.add(key)
          options.log(copyOf(serverUpdateCopy).handoff(options.layout.switchFile))
        }
      }
      return
    }
    if (
      !record ||
      !isOpen(record) ||
      record.step === 'recovery' ||
      lockHolder(options.layout.lockFile) ||
      resumeHolder(options.layout.lockFile)
    )
      return
    const key = resumeKey(record)
    if (submitted.has(key)) return
    if (last !== key) {
      previous = key
      return
    }
    const marker = `${options.layout.lockFile}.deferred-${randomUUID()}`
    submitted.add(key)
    try {
      const status = await resume(record, marker)
      if (status === 'busy') submitted.delete(key)
      if (status === 'accepted') accepted.set(key, marker)
    } catch (error) {
      options.log((error as Error).message)
    }
  }
  const timer = setInterval(
    () => void tick().catch((error) => options.log((error as Error).message)),
    options.intervalMs ?? ORPHAN_POLL_MS,
  )
  timer.unref()
  return {
    stop: () => {
      clearInterval(timer)
      collectDeferred()
    },
    tick,
  }
}
