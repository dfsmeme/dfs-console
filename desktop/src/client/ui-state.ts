import type { Language } from '@dfs/contracts'
import type { UpdateMode, UpdateState } from '@dfs/contracts/desktop'
import type { DesktopMode } from '../mode.ts'
import type { Connection } from './connections.ts'
import type { OriginKind } from './pairing.ts'

export type ClientView =
  | { kind: 'choose' }
  | { kind: 'list' }
  | { kind: 'open'; id: string }
  | { kind: 'offline'; id: string; error: string; retryAt: number | null }
  | { kind: 'revoked'; id: string }

export interface ConnectionItem extends Connection {
  kind: OriginKind
  kindName: string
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
}

export type AddInput = { link: string } | { address: string; code: string }

export type Result = { ok: true } | { ok: false; error: string }

export interface DesktopClientApi {
  state: () => Promise<ClientState>
  onState: (listener: (state: ClientState) => void) => void
  choose: (mode: DesktopMode) => Promise<void>
  add: (input: AddInput) => Promise<Result>
  open: (id: string) => Promise<void>
  rename: (id: string, name: string) => Promise<Result>
  remove: (id: string) => Promise<Result>
  retry: () => Promise<void>
  showList: () => Promise<void>
  switchToHost: () => Promise<void>
  updateCheck: () => Promise<void>
  updateMode: (mode: UpdateMode) => Promise<void>
  updateInstall: () => Promise<void>
  openExternal: (url: string) => Promise<void>
}

export const CLIENT_CHANNELS = {
  state: 'client:state',
  changed: 'client:changed',
  choose: 'client:choose',
  add: 'client:add',
  open: 'client:open',
  rename: 'client:rename',
  remove: 'client:remove',
  retry: 'client:retry',
  showList: 'client:show-list',
  switchToHost: 'client:switch-to-host',
  updateCheck: 'client:update-check',
  updateMode: 'client:update-mode',
  updateInstall: 'client:update-install',
  openExternal: 'client:open-external',
} as const
