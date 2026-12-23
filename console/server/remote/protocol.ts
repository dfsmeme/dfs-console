import type { RemotePluginVersions, RemoteScope } from '../../shared/api.ts'

export const REMOTE_PROTOCOL = 2
export const REMOTE_WRITE_PROTOCOL = 1

export const REMOTE_HANDSHAKE_PATH = '/api/remote/handshake'
export const REMOTE_LINK_PATH = '/api/remote/link'

export const LINK_HEARTBEAT_MS = 2_000
export const LINK_DEAD_MS = 7_000
export const CALL_TIMEOUT_MS = 30_000

export function proof(purpose: string, ...fields: (string | number | boolean)[]) {
  return JSON.stringify(['dfs-peer', REMOTE_PROTOCOL, purpose, ...fields])
}

export interface HandshakeRequest {
  protocol: number
  code: string
  name: string
  publicKey: string
  nonce: string
  signature: string
  received?: string
}

export type HandshakeResponse =
  | {
      ok: true
      protocol: number
      name: string
      publicKey: string
      signature: string
      epoch: string
      confirmed: boolean
      pending?: string[]
    }
  | { ok: false; protocol: number; error: string; code: string }

export interface Greeting {
  protocol: number
  publicKey: string
  name: string
  nonce: string
  write: number
  version: string
}

export function greetingFields(peer: Greeting) {
  return [peer.publicKey, peer.name, peer.nonce, peer.write, peer.version] as const
}

export const REMOTE_OPS = {
  'project.info': 'read',
  'files.list': 'read',
  'files.read': 'read',
  'files.search': 'read',
  'plugin.tools': 'read',
  'plugin.call': 'read',
  'files.write': 'edit',
  'files.patch': 'edit',
  'ops.result': 'read',
  'turn.changes': 'read',
  'turn.patch': 'read',
  'turn.undo': 'edit',
  'plugin.remoteRead': 'read',
  'renders.page': 'render',
  'assets.upload': 'edit',
  'assets.ticket': 'edit',
  'assets.cut': 'edit',
} as const satisfies Record<string, RemoteScope>

export type RemoteOp = keyof typeof REMOTE_OPS

export interface GrantedProjectMessage {
  firstGeneration: number
  projectId: string
  name: string
  title: string | null
  engine: string | null
  scopes: RemoteScope[]
  expiresAt: number
  generation: number
  limited?: string | null
}

export type LinkMessage =
  | (Greeting & { t: 'challenge' })
  | (Greeting & { t: 'hello'; epoch: string; signature: string })
  | { t: 'welcome'; signature: string }
  | { t: 'remove' | 'removed'; publicKey: string; epoch: string; signature: string }
  | { t: 'refuse'; code: string; error: string }
  | { t: 'task'; id: string; request: unknown }
  | { t: 'task-reply'; id: string; ok: true; result: unknown }
  | { t: 'task-reply'; id: string; ok: false; code: string; error: string }
  | {
      t: 'projects'
      sequence?: number
      pluginVersions?: RemotePluginVersions
      agentGrant?: string | null
      agentOutcomes?: true
      agentQuestions?: true
      projects: GrantedProjectMessage[]
      direct?: string[]
    }
  | {
      t: 'req'
      id: string
      op: string
      projectId: string
      generation: number
      session: string | null
      taskId?: string
      args: Record<string, unknown>
    }
  | { t: 'res'; id: string; ok: true; result: unknown }
  | { t: 'res'; id: string; ok: false; code: string; error: string }

export function parseLinkMessage(data: unknown): LinkMessage | null {
  try {
    const value = JSON.parse(String(data)) as { t?: unknown }
    return value && typeof value === 'object' && typeof value.t === 'string' ? (value as LinkMessage) : null
  } catch {
    return null
  }
}
