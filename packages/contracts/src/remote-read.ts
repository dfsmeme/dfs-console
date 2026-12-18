import { z } from 'zod'

export const HOST_REMOTE_READ_PATH = '/host/remote-read'
export const REMOTE_READ_TIMEOUT_MS = 25_000
export const REMOTE_READ_BODY_LIMIT = 256 * 1024
export const REMOTE_MACHINE_NAME_LIMIT = 100
export const REMOTE_FINGERPRINT_LIMIT = 40

const MachineId = z.string().min(1).max(80)

export const RemoteReadRequest = z.object({
  machine: MachineId.nullable().default(null),
  request: z.unknown(),
})

export type RemoteReadRequest = z.infer<typeof RemoteReadRequest>

export const REMOTE_SCOPE_LIMIT = 500

export const RemoteReadScope = z
  .array(z.object({ project: z.string().min(1).max(80), key: z.string().min(1).max(64) }))
  .max(REMOTE_SCOPE_LIMIT)

export type RemoteReadScope = z.infer<typeof RemoteReadScope>

export const RemoteMachineReply = z.object({
  machine: MachineId,
  name: z.string().max(REMOTE_MACHINE_NAME_LIMIT),
  fingerprint: z.string().min(1).max(REMOTE_FINGERPRINT_LIMIT).optional().catch(undefined),
  sameName: z.boolean().optional().catch(undefined),
  scope: RemoteReadScope.optional().catch(undefined),
  online: z.boolean(),
  ok: z.boolean(),
  result: z.unknown().optional(),
  error: z.string().nullable().default(null),
})

export type RemoteMachineReply = z.infer<typeof RemoteMachineReply>

export const RemoteReadReply = z.object({ machines: z.array(RemoteMachineReply) })

export type RemoteReadReply = z.infer<typeof RemoteReadReply>

export interface RemoteMachineIdentity {
  machine: string
  name: string
  fingerprint?: string | null
  sameName?: boolean
}

export function remoteMachineSameName(entry: RemoteMachineIdentity, all: readonly RemoteMachineIdentity[] = []) {
  return entry.sameName ?? all.some((other) => other.machine !== entry.machine && other.name === entry.name)
}

export function remoteMachineFingerprint(entry: RemoteMachineIdentity, all: readonly RemoteMachineIdentity[] = []) {
  return entry.fingerprint && remoteMachineSameName(entry, all) ? entry.fingerprint : null
}

export function remoteMachineLabel(entry: RemoteMachineIdentity, all: readonly RemoteMachineIdentity[] = []) {
  const fingerprint = remoteMachineFingerprint(entry, all)
  return fingerprint ? `${entry.name} · ${fingerprint}` : entry.name
}

export const RemotePluginRead = z.object({
  projects: z.array(z.string().min(1).max(80)).max(500),
  machine: z.string().max(REMOTE_MACHINE_NAME_LIMIT),
  request: z.unknown(),
})

export type RemotePluginRead = z.infer<typeof RemotePluginRead>

export const REMOTE_REF_PREFIX = 'remote~'

export function remoteRef(machine: string, id: string) {
  return `${REMOTE_REF_PREFIX}${machine}~${id}`
}

export function parseRemoteRef(ref: string): { machine: string; id: string } | null {
  if (!ref.startsWith(REMOTE_REF_PREFIX)) return null
  const rest = ref.slice(REMOTE_REF_PREFIX.length)
  const split = rest.indexOf('~')
  if (split <= 0 || split === rest.length - 1) return null
  return { machine: rest.slice(0, split), id: rest.slice(split + 1) }
}
