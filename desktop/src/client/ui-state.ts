import type { Language, LocalizedText } from '@dfs/contracts'
import type { UpdateMode, UpdateState } from '@dfs/contracts/desktop'
import type { Connection } from './connections.ts'
import type { HostInfo, OriginKind } from './pairing.ts'

export type ClientView<Message extends LocalizedText = string> =
  | { kind: 'list'; updates?: boolean }
  | { kind: 'open'; id: string }
  | { kind: 'offline'; id: string; error: Message; retryAt: number | null; retrying: boolean; kept: boolean }
  | { kind: 'revoked'; id: string }

export interface ConnectionItem extends Omit<Connection, 'lastError'> {
  lastError: string | null
  kind: OriginKind
  kindName: string
  host?: HostInfo
}

export interface DevelopmentState {
  version: string | null
  status: 'idle' | 'running' | 'stopping' | 'failed' | 'waiting'
}

export type KeyringState = 'system' | 'weak' | 'none'

export interface ClientState {
  view: ClientView
  connections: ConnectionItem[]
  currentId: string | null
  keyring: KeyringState
  version: string
  language: Language
  notice: string | null
  update: UpdateState | null
  development?: DevelopmentState
}

export type AddInput = { link: string } | { address: string; code: string }

export type Result = { ok: true } | { ok: false; error: string }

export interface DesktopClientApi {
  state: () => Promise<ClientState>
  onState: (listener: (state: ClientState) => void) => void
  add: (input: AddInput) => Promise<Result>
  open: (id: string) => Promise<void>
  rename: (id: string, name: string) => Promise<Result>
  remove: (id: string) => Promise<Result>
  retry: () => Promise<void>
  showList: () => Promise<void>
  updateCheck: () => Promise<void>
  updateMode: (mode: UpdateMode) => Promise<void>
  updateInstall: () => Promise<void>
  openExternal: (url: string) => Promise<void>
}

export const CLIENT_CHANNELS = {
  state: 'client:state',
  changed: 'client:changed',
  add: 'client:add',
  open: 'client:open',
  rename: 'client:rename',
  remove: 'client:remove',
  retry: 'client:retry',
  showList: 'client:show-list',
  updateCheck: 'client:update-check',
  updateMode: 'client:update-mode',
  updateInstall: 'client:update-install',
  openExternal: 'client:open-external',
} as const
