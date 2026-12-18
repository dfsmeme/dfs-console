import { lstatSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { splitRelease } from '@dfs/updater/server-manifest'
import { z } from 'zod'
import { serviceCopy } from '../copy/service.ts'
import { switchFileIn } from '../server-update/layout.ts'
import { readSwitch } from '../server-update/switch-record.ts'
import { readInstallRecord } from './install.ts'
import { INSTALL_FILE } from './unit.ts'

const release = z.string().refine((name) => !!splitRelease(name))
const time = z.int().positive()
const fileName = z
  .string()
  .min(1)
  .refine((value) => !value.includes('\0'))
const path = fileName.refine(isAbsolute)
const serviceLocation = z.object({ stateDir: path, dataDir: path, port: z.int().min(1).max(65535) })
const reason = z.string().refine((value) => value.trim().length > 0)
const databaseNames = z.array(fileName)
const verdict = z
  .object({ compatible: z.boolean(), newer: databaseNames, missing: databaseNames, unreadable: databaseNames })
  .refine(
    ({ compatible, newer, missing, unreadable }) =>
      compatible === (newer.length + missing.length + unreadable.length === 0),
  )
const change = { from: release, to: release, at: time }
const outcome = z
  .discriminatedUnion('kind', [
    z.object({ ...change, kind: z.literal('installed'), reason: z.null(), backups: z.null(), log: z.null() }),
    z.object({ ...change, kind: z.literal('rolled-back'), reason, backups: path, log: path }),
    z.object({ ...change, kind: z.literal('not-installed'), reason, backups: path.nullable(), log: path }),
  ])
  .refine(({ from, to }) => from !== to)

const done = z.object({
  id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._+-]*$/),
  resumeProtocol: z.literal(1).optional(),
  step: z.literal('done'),
  from: release,
  to: release,
  fromDir: release,
  toDir: release,
  previousDir: release.nullable(),
  startedAt: time,
  updatedAt: time,
  switchedAt: time.nullable(),
  backup: path.nullable(),
  databases: z.record(fileName, z.int().min(-1)).nullable(),
  reason: reason.nullable(),
  verdict: verdict.nullable(),
  outcome: outcome.nullable(),
})

function finished(file: string) {
  const result = done.safeParse(readSwitch(file))
  if (!result.success) return false
  const { from, to, fromDir, toDir, startedAt, updatedAt, switchedAt, backup, databases, outcome, verdict, reason } =
    result.data
  if (from !== fromDir || to !== toDir || from === to || updatedAt < startedAt) return false
  if (databases && !backup) return false
  if (outcome && outcome.at > updatedAt) return false
  const sameChange = outcome?.from === from && outcome.to === to
  if (switchedAt === null) {
    if (verdict || reason) return false
    if (!outcome || outcome.at < startedAt || (outcome.at === startedAt && !sameChange)) return databases === null
    return sameChange && outcome.kind === 'not-installed' && outcome.backups === backup
  }
  if (!backup || !databases || switchedAt < startedAt || switchedAt > updatedAt) return false
  if (!outcome || !sameChange || outcome.at < switchedAt) return false
  if (outcome.kind === 'installed') return !reason && !verdict
  return outcome.kind === 'rolled-back' && !!verdict && outcome.reason === reason && outcome.backups === backup
}

export class SetupBlocked extends Error {
  readonly file: string

  constructor(file: string) {
    super(copyOf(serviceCopy).setupBlocked(file))
    this.file = file
  }
}

function entryAt(file: string) {
  return lstatSync(file, { throwIfNoEntry: false })
}

export function checkSetup(prefix: string) {
  let file = join(prefix, INSTALL_FILE)
  try {
    const installed = entryAt(file)
    if (!installed && (entryAt(join(prefix, 'current')) || entryAt(join(prefix, 'previous')))) throw new Error()
    const record = installed?.isFile() ? readInstallRecord(prefix) : null
    if (installed && !serviceLocation.safeParse(record).success) throw new Error()
    const dirs = new Set<string>()
    if (record) dirs.add(record.stateDir)
    dirs.add(join(prefix, 'state'))
    for (const dir of dirs) {
      file = dir
      const state = entryAt(dir)
      if (!state && dir !== record?.stateDir) continue
      if (!state?.isDirectory()) throw new Error()
      file = switchFileIn(dir)
      const entry = entryAt(file)
      if (entry && (!entry.isFile() || !finished(file))) throw new Error()
    }
    return record
  } catch {
    throw new SetupBlocked(file)
  }
}
