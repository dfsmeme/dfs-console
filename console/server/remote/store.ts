import { randomBytes } from 'node:crypto'
import { parseRemoteRef, REMOTE_REF_PREFIX } from '@dfs/contracts'
import {
  REMOTE_SCOPES,
  type RemoteAuditEntry,
  type RemoteGrantView,
  type RemoteScope,
  remoteProjectId,
} from '../../shared/api.ts'
import { type Database, transaction } from '../db.ts'
import { sha256 } from '../hash.ts'
import { generatePairingCode, normalizePairingCode, PAIRING_CODE_TTL_MS } from '../pairing-codes.ts'
import { localHistory, saveLocalHistory } from './local-history.ts'
import { delegatedProject, delegatedSession } from './task-protocol.ts'

export type PeerRole = 'grantor' | 'grantee'

export interface PeerRow {
  id: string
  role: PeerRole
  name: string
  publicKey: string
  address: string | null
  confirmedAt: number | null
  createdAt: number
  lastSeenAt: number | null
}

export interface Relationship {
  publicKey: string
  epoch: string
  granteeId: string
  grantorId: string
  confirmed: boolean
}

function interruptedKey({ publicKey, granteeId, grantorId, epoch }: Relationship) {
  return `remote.additionInterrupted.${sha256(JSON.stringify([publicKey, granteeId, grantorId, epoch]))}`
}

function readSinceKey(peerId: string, projectId: string) {
  return `remote.readSince.${sha256(JSON.stringify([peerId, projectId]))}`
}

export interface Removal {
  publicKey: string
  epoch: string
  address: string | null
}

export interface GrantedProject {
  projectId: string
  name: string
  title: string | null
  engine: string | null
  scopes: RemoteScope[]
  expiresAt: number
  generation: number
  revokedAt: number | null
}

interface PeerRecord {
  id: string
  role: PeerRole
  name: string
  public_key: string
  address: string | null
  confirmed_at: number | null
  created_at: number
  last_seen_at: number | null
}

function peerOf(row: PeerRecord): PeerRow {
  return {
    id: row.id,
    role: row.role,
    name: row.name,
    publicKey: row.public_key,
    address: row.address,
    confirmedAt: row.confirmed_at,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
  }
}

export function parseScopes(text: string): RemoteScope[] {
  try {
    const value = JSON.parse(text) as unknown
    if (!Array.isArray(value)) return []
    return REMOTE_SCOPES.filter((scope) => value.includes(scope))
  } catch {
    return []
  }
}

export class RemoteStore {
  readonly #db: Database
  readonly #now: () => number

  constructor(db: Database, now: () => number = Date.now) {
    this.#db = db
    this.#now = now
  }

  issueInvite(now = Date.now()) {
    const code = generatePairingCode()
    this.#db
      .prepare('INSERT INTO remote_invites (code_hash, created_at, expires_at) VALUES (?, ?, ?)')
      .run(sha256(code), now, now + PAIRING_CODE_TTL_MS)
    this.#db.prepare('DELETE FROM remote_invites WHERE expires_at < ?').run(now - PAIRING_CODE_TTL_MS)
    return { code, expiresAt: now + PAIRING_CODE_TTL_MS }
  }

  consumeInvite(code: string, now = Date.now()): 'ok' | 'unknown' | 'used' | 'expired' {
    const hash = sha256(normalizePairingCode(code))
    const consumed = this.#db
      .prepare(
        'UPDATE remote_invites SET used_at = ? WHERE code_hash = ? AND used_at IS NULL AND expires_at > ? RETURNING code_hash',
      )
      .get(now, hash, now)
    if (consumed) return 'ok'
    const row = this.#db.prepare('SELECT used_at FROM remote_invites WHERE code_hash = ?').get(hash) as
      | { used_at: number | null }
      | undefined
    if (!row) return 'unknown'
    return row.used_at !== null ? 'used' : 'expired'
  }

  peers(role: PeerRole): PeerRow[] {
    return (
      this.#db
        .prepare('SELECT * FROM remote_peers WHERE role = ? ORDER BY created_at, rowid')
        .all(role) as unknown as PeerRecord[]
    ).map(peerOf)
  }

  peer(id: string): PeerRow | null {
    const row = this.#db.prepare('SELECT * FROM remote_peers WHERE id = ?').get(id) as PeerRecord | undefined
    return row ? peerOf(row) : null
  }

  peerByKey(role: PeerRole, publicKey: string): PeerRow | null {
    const row = this.#db.prepare('SELECT * FROM remote_peers WHERE role = ? AND public_key = ?').get(role, publicKey) as
      | PeerRecord
      | undefined
    return row ? peerOf(row) : null
  }

  relationship(id: string): Relationship | null {
    const row = this.#db
      .prepare(`SELECT a.public_key AS publicKey, a.epoch, a.id AS granteeId, b.id AS grantorId,
      a.confirmed_at IS NOT NULL AND b.confirmed_at IS NOT NULL AS confirmed
      FROM remote_peers a JOIN remote_peers b ON a.public_key = b.public_key AND a.epoch = b.epoch
      WHERE a.role = 'grantee' AND b.role = 'grantor' AND (a.id = ? OR b.id = ?)`)
      .get(id, id) as (Omit<Relationship, 'confirmed'> & { confirmed: number }) | undefined
    return row ? { ...row, confirmed: Boolean(row.confirmed) } : null
  }

  markAdditionInterrupted(publicKey: string) {
    const local = this.peerByKey('grantee', publicKey)
    const peer = local && this.relationship(local.id)
    if (!peer || peer.confirmed) return
    this.#db.prepare("INSERT OR IGNORE INTO preferences (key, value) VALUES (?, '1')").run(interruptedKey(peer))
  }

  additionInterrupted(peer: Relationship) {
    return !!this.#db.prepare('SELECT 1 FROM preferences WHERE key = ?').get(interruptedKey(peer))
  }

  #clearInterruption(peer: Relationship) {
    this.#db.prepare('DELETE FROM preferences WHERE key = ?').run(interruptedKey(peer))
  }

  saveRelationship(
    input: Removal & { name: string },
    now = Date.now(),
    change?: { previous: Relationship; crossed: boolean },
  ) {
    return transaction(this.#db, () => {
      const { name, publicKey, address, epoch } = input
      if (change) {
        const { previous, crossed } = change
        const match = 'WHERE public_key = ? AND epoch = ? AND id IN (?, ?)'
        const args = [publicKey, previous.epoch, previous.granteeId, previous.grantorId]
        const result = crossed
          ? this.#db.prepare(`UPDATE remote_peers SET epoch = ? ${match} AND confirmed_at IS NULL`).run(epoch, ...args)
          : this.#db.prepare(`DELETE FROM remote_peers ${match}`).run(...args)
        if (result.changes !== 2) throw new Error('stale relationship')
      }
      const insert = this.#db.prepare(`INSERT INTO remote_peers (id, role, name, public_key, address, epoch, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(role, public_key) DO UPDATE SET name=excluded.name,
        address=coalesce(excluded.address, remote_peers.address) WHERE remote_peers.epoch=excluded.epoch RETURNING id`)
      for (const role of ['grantee', 'grantor']) {
        const id = `peer_${randomBytes(12).toString('base64url')}`
        if (!insert.get(id, role, name, publicKey, role === 'grantee' ? address : null, epoch, now))
          throw new Error('stale relationship')
      }
      const saved = this.peerByKey('grantee', publicKey) as PeerRow
      if (change) this.#clearInterruption(change.previous)
      else if (address !== null) {
        const current = this.relationship(saved.id)
        if (current) this.#clearInterruption(current)
      }
      return saved
    })
  }

  confirmRelationship(id: string, now = Date.now()) {
    this.#db
      .prepare(
        'UPDATE remote_peers SET confirmed_at = ? WHERE public_key = (SELECT public_key FROM remote_peers WHERE id = ?)',
      )
      .run(now, id)
  }

  connected({ publicKey, epoch }: Relationship, name: string, origin: string | null, now = Date.now()) {
    this.#db
      .prepare(`UPDATE remote_peers SET last_seen_at = ?, name = ?,
      address = CASE WHEN role = 'grantor' THEN coalesce(?, address) ELSE address END WHERE public_key = ?`)
      .run(now, name, origin, publicKey)
    this.#db.prepare('DELETE FROM remote_removals WHERE public_key = ? AND epoch <> ?').run(publicKey, epoch)
  }

  removeRelationship(peer: Relationship, notify: boolean) {
    return transaction(this.#db, () => {
      const relationship = this.relationship(peer.grantorId)
      if (
        !relationship ||
        relationship.grantorId !== peer.grantorId ||
        relationship.epoch !== peer.epoch ||
        relationship.publicKey !== peer.publicKey
      )
        return
      for (const project of this.grantedProjects(peer.grantorId)) {
        if (project.revokedAt !== null) continue
        this.#saveHistory(relationship, project)
        this.#closeThreads(peer.grantorId, project.projectId)
      }
      if (notify)
        this.#db
          .prepare(`INSERT OR IGNORE INTO remote_removals (public_key, epoch, address)
        SELECT public_key, epoch, address FROM remote_peers WHERE id = ? AND epoch = ?`)
          .run(peer.granteeId, peer.epoch)
      this.#db.prepare('DELETE FROM remote_peers WHERE public_key = ? AND epoch = ?').run(peer.publicKey, peer.epoch)
      this.#clearInterruption(peer)
    })
  }

  removals(): Removal[] {
    return this.#db
      .prepare('SELECT public_key AS publicKey, epoch, address FROM remote_removals')
      .all() as unknown as Removal[]
  }

  removal({ publicKey, epoch }: Pick<Removal, 'publicKey' | 'epoch'>) {
    return this.#db
      .prepare('SELECT address FROM remote_removals WHERE public_key = ? AND epoch = ?')
      .get(publicKey, epoch) as Pick<Removal, 'address'> | undefined
  }

  redirectRemoval({ publicKey, epoch, address }: Removal & { address: string }) {
    return (
      this.#db
        .prepare('UPDATE remote_removals SET address = ? WHERE public_key = ? AND epoch = ?')
        .run(address, publicKey, epoch).changes > 0
    )
  }

  notified(publicKey: string, epoch: string) {
    return (
      this.#db.prepare('DELETE FROM remote_removals WHERE public_key = ? AND epoch = ?').run(publicKey, epoch).changes >
      0
    )
  }

  grant(peerId: string, projectId: string): RemoteGrantView | null {
    return this.grants(peerId, projectId)[0] ?? null
  }

  grants(peerId?: string, projectId?: string): RemoteGrantView[] {
    const rows = this.#db
      .prepare(`SELECT peer_id AS peerId, project_id AS projectId, scopes,
      expires_at AS expiresAt, generation, first_generation AS firstGeneration, revoked_at AS revokedAt FROM remote_grants
      WHERE (? IS NULL OR peer_id = ?) AND (? IS NULL OR project_id = ?)`)
      .all(peerId ?? null, peerId ?? null, projectId ?? null, projectId ?? null) as unknown as (Omit<
      RemoteGrantView,
      'scopes'
    > & { scopes: string })[]
    return rows.map((row) => ({ ...row, scopes: parseScopes(row.scopes) }))
  }

  setGrant(
    peerId: string,
    input: { projectIds: string[]; scopes: RemoteScope[]; expiresAt: number },
    now = Date.now(),
  ): RemoteGrantView {
    const scopes = REMOTE_SCOPES.filter((scope) => input.scopes.includes(scope))
    const save = this.#db.prepare(`INSERT INTO remote_grants
      (peer_id, project_id, scopes, expires_at, generation, created_at, updated_at)
      VALUES (?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT(peer_id, project_id) DO UPDATE SET scopes = excluded.scopes,
      first_generation = CASE WHEN revoked_at IS NOT NULL OR expires_at <= excluded.updated_at THEN generation + 1 ELSE first_generation END,
      expires_at = excluded.expires_at, generation = generation + 1, revoked_at = NULL,
      updated_at = excluded.updated_at
      WHERE revoked_at IS NOT NULL OR scopes <> excluded.scopes OR expires_at <> excluded.expires_at`)
    return transaction(this.#db, () => {
      for (const id of new Set(input.projectIds))
        save.run(peerId, id, JSON.stringify(scopes), input.expiresAt, now, now)
      return this.grant(peerId, input.projectIds[0]) as RemoteGrantView
    })
  }

  revokeGrant(peerId: string, now = Date.now(), projectId?: string) {
    return (
      this.#db
        .prepare(`UPDATE remote_grants SET revoked_at = ?, updated_at = ?
      WHERE peer_id = ? AND revoked_at IS NULL AND (? IS NULL OR project_id = ?)`)
        .run(now, now, peerId, projectId ?? null, projectId ?? null).changes > 0
    )
  }

  audit(
    entry: Omit<RemoteAuditEntry, 'id' | 'initiatorId' | 'initiatorName'> & {
      initiator?: { id: string; name: string } | null
    },
  ) {
    this.#db
      .prepare(
        'INSERT INTO remote_audit (peer_id, peer_name, generation, at, session, kind, project_id, target, ok, detail, initiator_id, initiator_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        entry.peerId,
        entry.peerName,
        entry.generation,
        entry.at,
        entry.session,
        entry.kind,
        entry.projectId,
        entry.target,
        entry.ok ? 1 : 0,
        entry.detail,
        entry.initiator === undefined ? entry.peerId : (entry.initiator?.id ?? null),
        entry.initiator === undefined ? entry.peerName : (entry.initiator?.name ?? null),
      )
  }

  auditLog(options: { peerId?: string | null; before?: number | null; limit?: number } = {}): RemoteAuditEntry[] {
    const limit = Math.min(Math.max(options.limit ?? 200, 1), 5000)
    const rows = this.#db
      .prepare(
        `SELECT * FROM remote_audit WHERE (?1 IS NULL OR peer_id = ?1 OR initiator_id = ?1) AND (?2 IS NULL OR id < ?2) ORDER BY id DESC LIMIT ?3`,
      )
      .all({ 1: options.peerId ?? null, 2: options.before ?? null, 3: limit }) as {
      id: number
      peer_id: string
      peer_name: string
      initiator_id: string | null
      initiator_name: string | null
      generation: number | null
      at: number
      session: string | null
      kind: string
      project_id: string | null
      target: string | null
      ok: number
      detail: string | null
    }[]
    return rows.map((row) => ({
      id: row.id,
      peerId: row.peer_id,
      peerName: row.peer_name,
      initiatorId: row.initiator_id,
      initiatorName: row.initiator_name,
      generation: row.generation,
      at: row.at,
      session: row.session,
      kind: row.kind,
      projectId: row.project_id,
      target: row.target,
      ok: row.ok === 1,
      detail: row.detail,
    }))
  }

  grantedProjects(peerId: string): GrantedProject[] {
    const rows = this.#db.prepare('SELECT * FROM remote_projects WHERE peer_id = ? ORDER BY name').all(peerId) as {
      project_id: string
      name: string
      title: string | null
      engine: string | null
      scopes: string
      expires_at: number
      generation: number
      revoked_at: number | null
    }[]
    return rows.map((row) => ({
      projectId: row.project_id,
      name: row.name,
      title: row.title,
      engine: row.engine,
      scopes: parseScopes(row.scopes),
      expiresAt: row.expires_at,
      generation: row.generation,
      revokedAt: row.revoked_at,
    }))
  }

  readSince(peerId: string, projectId: string) {
    const row = this.#db.prepare('SELECT value FROM preferences WHERE key = ?').get(readSinceKey(peerId, projectId)) as
      | { value: string }
      | undefined
    return Number(row?.value ?? 0)
  }

  #saveHistory(peer: Relationship, project: GrantedProject) {
    if (peer.confirmed && project.scopes.includes('read'))
      saveLocalHistory(this.#db, remoteProjectId(peer.grantorId, project.projectId), peer.epoch, project.expiresAt)
  }

  #closeThreads(peerId: string, projectId: string) {
    this.#db
      .prepare('INSERT OR IGNORE INTO remote_closed_threads SELECT id FROM threads WHERE project_id = ?')
      .run(remoteProjectId(peerId, projectId))
  }

  expireProject(projectId: string, now = this.#now()) {
    const ref = parseRemoteRef(projectId)
    if (!ref?.machine.startsWith('peer_')) return
    const due = this.#db
      .prepare(`SELECT 1 FROM remote_projects
      WHERE peer_id=? AND project_id=? AND revoked_at IS NULL AND expires_at<=?
      AND EXISTS (SELECT 1 FROM threads t WHERE t.project_id=?
        AND NOT EXISTS (SELECT 1 FROM remote_closed_threads c WHERE c.thread_id=t.id))`)
      .get(ref.machine, ref.id, now, projectId)
    if (!due) return
    const freeze = () => {
      const grant = this.grantedProjects(ref.machine).find((p) => p.projectId === ref.id)
      if (!grant || grant.revokedAt !== null || grant.expiresAt > now) return
      const peer = this.relationship(ref.machine)
      if (peer?.grantorId === ref.machine) this.#saveHistory(peer, grant)
      this.#closeThreads(ref.machine, ref.id)
    }
    if (this.#db.isTransaction) freeze()
    else transaction(this.#db, freeze)
  }

  #thread(id: string) {
    return this.#db.prepare('SELECT id, project_id AS projectId FROM threads WHERE id=?').get(id) as
      | { id: string; projectId: string }
      | undefined
  }

  expireThread(id: string) {
    const thread = this.#thread(id)
    if (thread) this.expireProject(thread.projectId)
  }

  readThrough(id: string) {
    const thread = this.#thread(id)
    if (!thread) return 0
    const access = this.threadAccess(thread)
    if (access === 'current') return Number.MAX_SAFE_INTEGER
    return access === 'history' ? (localHistory(this.#db, id)?.seq ?? 0) : 0
  }

  history(thread: { id: string; projectId: string }) {
    if (!thread.projectId.startsWith(REMOTE_REF_PREFIX)) return undefined
    this.expireProject(thread.projectId)
    return localHistory(this.#db, thread.id)
  }

  #readGranted(peerId: string, projectId: string, now: number) {
    const project = this.#db
      .prepare(
        'SELECT scopes FROM remote_projects WHERE peer_id = ? AND project_id = ? AND revoked_at IS NULL AND expires_at > ?',
      )
      .get(peerId, projectId, now) as { scopes: string } | undefined
    return !!project && parseScopes(project.scopes).includes('read')
  }

  threadAccess(thread: { id: string; projectId: string; seq?: number }): 'current' | 'history' | 'hidden' {
    if (delegatedSession(thread.id) || delegatedProject(thread.projectId)) return 'hidden'
    if (!thread.projectId.startsWith(REMOTE_REF_PREFIX)) return 'current'
    const key = parseRemoteRef(thread.projectId)
    if (!key?.machine.startsWith('peer_')) return 'hidden'
    const now = this.#now()
    this.expireProject(thread.projectId, now)
    const saved = localHistory(this.#db, thread.id)
    if (saved && (saved.projectId !== thread.projectId || (thread.seq ?? 0) > saved.seq)) return 'hidden'
    const peer = this.relationship(key.machine)
    if (!peer) return saved && !this.peer(key.machine) ? 'history' : 'hidden'
    if (peer.grantorId !== key.machine || !peer.confirmed) return 'hidden'
    if (saved) return peer.epoch === saved.epoch ? 'history' : 'hidden'
    if (this.#sealed(thread.id)) return 'hidden'
    return this.#readGranted(key.machine, key.id, now) ? 'current' : 'hidden'
  }

  closedThreads(projectId: string) {
    this.expireProject(projectId)
    const rows = this.#db
      .prepare('SELECT t.id FROM threads t JOIN remote_closed_threads c ON c.thread_id=t.id WHERE t.project_id=?')
      .all(projectId) as { id: string }[]
    return rows.flatMap(({ id }) => (this.threadAccess({ id, projectId }) === 'history' ? [id] : []))
  }

  #sealed(threadId: string) {
    return this.#db.prepare('SELECT 1 FROM remote_closed_threads WHERE thread_id = ?').get(threadId) !== undefined
  }

  removedProject(projectId: string) {
    const ref = parseRemoteRef(projectId)
    return !!ref?.machine.startsWith('peer_') && !this.peer(ref.machine)
  }

  closedThread(threadId: string) {
    const thread = this.#thread(threadId)
    if (!thread) return false
    this.expireProject(thread.projectId)
    return this.#sealed(threadId) || this.removedProject(thread.projectId)
  }

  replaceGrantedProjects(
    peerId: string,
    projects: (Omit<GrantedProject, 'revokedAt'> & { firstGeneration: number })[],
    now = this.#now(),
  ) {
    return transaction(this.#db, () => {
      const relationship = this.relationship(peerId)
      const known = new Map(this.grantedProjects(peerId).map((project) => [project.projectId, project]))
      const listed = new Map(projects.map((project) => [project.projectId, project]))
      for (const previous of known.values()) {
        const next = listed.get(previous.projectId)
        if (
          next &&
          (next.generation < previous.generation ||
            (next.generation === previous.generation &&
              (previous.revokedAt !== null || next.expiresAt !== previous.expiresAt)))
        )
          return false
      }
      for (const previous of known.values()) {
        if (previous.revokedAt !== null) continue
        const next = listed.get(previous.projectId)
        const continuous = next && previous.expiresAt > now && previous.generation >= next.firstGeneration
        if (continuous && (!previous.scopes.includes('read') || next.scopes.includes('read'))) continue
        if (relationship?.grantorId === peerId) this.#saveHistory(relationship, previous)
        this.#closeThreads(peerId, previous.projectId)
        if (!next) {
          this.#db
            .prepare('UPDATE remote_projects SET revoked_at = ?, updated_at = ? WHERE peer_id = ? AND project_id = ?')
            .run(now, now, peerId, previous.projectId)
        }
      }
      for (const project of projects) {
        const previous = known.get(project.projectId)
        if (project.scopes.includes('read') && (!previous?.scopes.includes('read') || previous.revokedAt !== null))
          this.#closeThreads(peerId, project.projectId)
        const stillRead =
          previous?.revokedAt === null &&
          previous.expiresAt > now &&
          previous.generation >= project.firstGeneration &&
          previous.scopes.includes('read')
        if (project.scopes.includes('read') && !stillRead)
          this.#db
            .prepare(
              'INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
            )
            .run(readSinceKey(peerId, project.projectId), String(project.generation))
        this.#db
          .prepare(
            `INSERT INTO remote_projects (peer_id, project_id, name, title, engine, scopes, expires_at, generation, revoked_at, updated_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
ON CONFLICT (peer_id, project_id) DO UPDATE SET name = excluded.name, title = excluded.title, engine = excluded.engine,
scopes = excluded.scopes, expires_at = excluded.expires_at, generation = excluded.generation, revoked_at = NULL, updated_at = excluded.updated_at`,
          )
          .run(
            peerId,
            project.projectId,
            project.name,
            project.title,
            project.engine,
            JSON.stringify(project.scopes),
            project.expiresAt,
            project.generation,
            now,
          )
      }
      return true
    })
  }
}
