import { rmSync } from 'node:fs'
import {
  ASSET_KINDS,
  type AssetBrief,
  type AssetBriefsResponse,
  type AssetContent,
  type AssetKind,
  type AssetRefsResponse,
  copyOf,
  formatList,
  withDetail,
} from '@dfs/contracts'
import type { ItemMarks } from '@dfs/plugin-server/collections'
import type {
  AssetDeleteResponse,
  AssetDetail,
  AssetDetailResponse,
  AssetEditResponse,
  AssetItem,
  AssetList,
  AssetProbe,
  AssetsDeleteResponse,
  AssetUse,
  AssetUsesResponse,
  DeletePlan,
  LibraryVersion,
  ProjectLabel,
  ProjectRefName,
  UnusedCount,
} from '../shared/api.ts'
import { sourceCopy } from '../shared/copy/sources.ts'
import { projectText } from '../shared/project-text.ts'
import { catalogCopy } from './copy/catalog.ts'
import { usesCopy } from './copy/uses.ts'
import type { DerivedFiles } from './derive.ts'
import type { AssetFilter, AssetRecord, Library, ProbedAsset, ProjectRef } from './library.ts'
import { cleanName } from './library.ts'
import { originalPlayable } from './probe.ts'
import type { ProjectNames } from './projects.ts'
import type { Sources } from './sources.ts'
import { isMovingError, STORAGE_MOVING, type StorageGate } from './storage.ts'
import type { AssetUses } from './uses.ts'

export interface CatalogOptions {
  sources?: Sources
  hosted?: boolean
  library: Library
  derived: DerivedFiles
  names: ProjectNames
  gate: StorageGate
  uses?: Pick<AssetUses, 'view' | 'used'>
}

type LabelOf = (id: string | null) => ProjectLabel | null

const NOT_ASKED = (): UnusedCount['unanswered'] => [
  { plugin: 'console', name: copyOf(usesCopy).console, reason: 'failed' },
]
const NO_MARKS: ItemMarks = { favorite: false, collections: [] }

function refName(id: string, labelOf: LabelOf): ProjectRefName {
  const label = labelOf(id)
  return { id, name: label?.name ?? null, dir: label?.dir ?? null }
}

function byProjectName(a: ProjectRefName, b: ProjectRefName) {
  if (a.name === null || b.name === null) return Number(a.name === null) - Number(b.name === null)
  return a.name.localeCompare(b.name, 'zh')
}

export function isAssetKind(value: unknown): value is AssetKind {
  return typeof value === 'string' && (ASSET_KINDS as readonly string[]).includes(value)
}

export class Catalog {
  readonly #options: CatalogOptions

  constructor(options: CatalogOptions) {
    this.#options = options
  }

  version(): LibraryVersion {
    const { library, derived } = this.#options
    return { run: library.run, revision: library.revision, derived: derived.revision }
  }

  probe({ record, previousKind }: ProbedAsset): AssetProbe {
    const { id, kind, media, duration, width, height } = record
    return {
      id,
      kind,
      previousKind,
      media,
      duration,
      width,
      height,
      originalPlayable: originalPlayable(media, record.ext, record.info),
      derived: this.#options.derived.status(record),
    }
  }

  item(
    record: AssetRecord,
    labelOf: LabelOf,
    marks: ItemMarks = this.#options.library.collections.marks([record.id])(record.id),
    online?: ReadonlySet<string>,
  ): AssetItem {
    const project = labelOf(record.projectId)
    return {
      id: record.id,
      name: record.name,
      kind: record.kind,
      mimeType: record.mimeType,
      size: record.size,
      duration: record.duration,
      width: record.width,
      height: record.height,
      projectId: record.projectId as AssetItem['projectId'],
      uploadedAt: record.uploadedAt,
      ext: record.ext,
      folderPath: record.folderPath,
      media: record.media,
      projectName: project?.name ?? null,
      projectDir: project?.dir ?? null,
      ...(record.preservation
        ? { onDemand: record.preservation !== 'external' || !online || online.has(record.id) }
        : {}),
      imported: record.sourcePath !== null || !!record.preservation,
      originalPlayable: originalPlayable(record.media, record.ext, record.info),
      derived: this.#options.derived.status(record),
      ...marks,
    }
  }

  brief(record: AssetRecord, labelOf: LabelOf): AssetBrief {
    const {
      onDemand: _onDemand,
      media: _media,
      derived: _derived,
      projectDir: _projectDir,
      imported: _imported,
      folderPath: _folderPath,
      favorite: _favorite,
      collections: _collections,
      ...brief
    } = this.item(record, labelOf, NO_MARKS)
    return { ...brief, hash: record.hash }
  }

  async inFolder(folder: string, source?: string): Promise<AssetItem[]> {
    const labelOf = await this.#options.names.lookup()
    return this.#options.library.inFolder(folder, source).map((record) => this.item(record, labelOf))
  }

  async registerRefs(projectId: string, refs: readonly ProjectRef[]): Promise<AssetRefsResponse> {
    const { sources, library } = this.#options
    if (sources)
      for (const id of new Set(refs.map((r) => r.assetId))) {
        const record = library.get(id)
        if (record && (record.preservation || sources.tracking(id))) await sources.originals.preserve(record)
      }
    this.#options.library.replaceRefs(projectId, refs)
    const labelOf = await this.#options.names.lookup()
    const assets: AssetRefsResponse['assets'] = {}
    for (const ref of refs) {
      if (Object.hasOwn(assets, ref.assetId)) continue
      const record = this.#options.library.get(ref.assetId)
      assets[ref.assetId] = record ? this.brief(record, labelOf) : null
    }
    return { ok: true, assets }
  }

  async content(id: string, preserve = false): Promise<AssetContent> {
    const { sources, library } = this.#options
    let record = library.get(id)
    if (sources && preserve && record && (record.preservation || sources.tracking(id))) {
      record = await sources.originals.preserve(record)
      record = await sources.originals.inspect(record)
    }
    return this.#content(record)
  }

  async contentByHash(hash: string): Promise<AssetContent> {
    return this.#content(this.#options.library.byHash(hash))
  }

  async #available(record: AssetRecord) {
    const { sources, library, gate } = this.#options
    if (sources) return sources.originals.available(record)
    return (await library.files.stored(gate.root, record, gate.readSignal()).catch(() => null)) === 'ready'
  }

  async #content(record: AssetRecord | undefined): Promise<AssetContent> {
    if (!record || !(await this.#available(record))) return { asset: null, localPath: null }
    const labelOf = await this.#options.names.lookup()
    const { gate, derived } = this.#options
    return {
      asset: this.brief(record, labelOf),
      ...(record.media === 'video' && derived.status(record).preview === 'ready'
        ? { previewPath: derived.previewFile(record) }
        : {}),
      ...(record.preservation ? { independent: true } : {}),
      localPath:
        gate.config.kind === 'local'
          ? this.#options.sources
            ? this.#options.sources.originals.path(record)
            : gate.path(record.fileKey)
          : null,
    }
  }

  async briefs(ids: readonly string[]): Promise<AssetBriefsResponse> {
    const labelOf = await this.#options.names.lookup()
    const assets: AssetBriefsResponse['assets'] = {}
    for (const id of ids) {
      if (Object.hasOwn(assets, id)) continue
      const record = this.#options.library.get(id)
      assets[id] = record ? this.brief(record, labelOf) : null
    }
    return { assets }
  }

  async briefOf(id: string) {
    const record = this.#options.library.get(id)
    return record ? this.brief(record, await this.#options.names.lookup()) : null
  }

  async itemOf(record: AssetRecord) {
    return this.item(record, await this.#options.names.lookup())
  }

  async #unusedAmong(): Promise<{ ids: string[]; unanswered: UnusedCount['unanswered'] }> {
    const candidates = this.#options.library.maybeUnused()
    if (!this.#options.uses) return { ids: [], unanswered: NOT_ASKED() }
    const { ids, unanswered } = await this.#options.uses.used(candidates)
    return unanswered.length ? { ids: [], unanswered } : { ids: candidates.filter((id) => !ids.has(id)), unanswered }
  }

  async unusedCount(filter: AssetFilter): Promise<UnusedCount> {
    const version = this.version()
    const { ids, unanswered } = await this.#unusedAmong()
    const count = this.#options.library.matching({ ...filter, show: null, collection: null, among: ids })
    return { version, count, unanswered }
  }

  async list(asked: AssetFilter, current: string | null): Promise<AssetList> {
    const { library, names } = this.#options
    const version = this.version()
    const labelOf = await names.lookup()
    const unused = asked.show === 'unused' && !asked.collection ? await this.#unusedAmong() : null
    const filter = unused ? { ...asked, among: unused.ids } : asked
    const { records, total } = library.list(filter)
    if (filter.folder && filter.source) {
      const paths = library.folderPaths(filter.folder, filter.source)
      for (const record of records) record.folderPath = paths.get(record.id) ?? record.folderPath
    }
    const marksOf = library.collections.marks(records.map((record) => record.id))
    const online = records.some((r) => r.preservation === 'external') ? this.#options.sources?.onlineIds() : undefined
    const counts = library.projectCounts()
    if (filter.project && !counts.some((entry) => entry.projectId === filter.project)) {
      counts.push({ projectId: filter.project, count: 0 })
    }
    const projects = counts
      .map((entry) => ({ ...refName(entry.projectId, labelOf), count: entry.count }))
      .sort(byProjectName)
    return {
      version,
      sources: this.#options.sources?.list(),
      folders: library.folders(),
      facets: library.facets(filter),
      collections: library.collections.list().map(({ id, name }) => ({ id, name })),
      unanswered: unused?.unanswered ?? [],
      assets: records.map((record) => this.item(record, labelOf, marksOf(record.id), online)),
      total,
      libraryTotal: library.count(),
      projects,
      currentProject: current ? refName(current, labelOf) : null,
      projectNamesKnown: names.known,
    }
  }

  #uses(record: AssetRecord, labelOf: LabelOf): AssetUse[] {
    return this.#options.library.usesOf(record.id).map((use) => {
      const project = labelOf(use.projectId)
      return {
        projectId: use.projectId,
        projectName: project?.name ?? null,
        projectDir: project?.dir ?? null,
        path: use.path,
      }
    })
  }

  async destinations() {
    const { names } = this.#options
    names.invalidate()
    const labelOf = await names.lookup()
    return names
      .ids()
      .map((id) => refName(id, labelOf))
      .sort(byProjectName)
  }

  async associate(ids: string[], projectId: string, follow?: { id: string; folder: string }) {
    const { library, names } = this.#options
    names.invalidate()
    await names.refresh()
    if (!names.known || !names.label(projectId) || library.existing(ids).length !== ids.length) return false
    if (follow) {
      const { sources } = this.#options
      const members = library.folderPaths(follow.folder, follow.id)
      if (!sources?.get(follow.id) || members.size !== ids.length || !ids.every((id) => members.has(id))) return false
      sources.follow(follow.id, follow.folder.split('/').slice(1).join('/'), projectId)
      library.sourceChanged()
    }
    library.associate(ids, projectId, !!follow)
    return true
  }

  async detail(id: string, derive = true) {
    return (await this.detailResponse(id, derive)).asset
  }

  async detailResponse(id: string, derive = true): Promise<AssetDetailResponse> {
    let version = this.version()
    const { sources, library, derived } = this.#options
    let record = library.get(id)
    if (!record) return { version, asset: null }
    const available = await this.#available(record)
    if (available && sources && record.preservation) {
      const inspected = await sources.originals.inspect(record)
      const own = version.revision + Number(inspected !== record)
      if (library.revision === own) version = { ...version, revision: own }
      record = inspected
      if (derive && sources.originals.path(record)) derived.ensure(record)
    }
    const labelOf = await this.#options.names.lookup()
    return {
      version,
      asset: {
        ...this.item(record, labelOf),
        hash: record.hash,
        info: record.info,
        sourcePath: record.sourcePath,
        associations: library.associations(id),
        preservation: record.preservation,
        locations: sources?.locations(id) ?? library.locations(id),
        available,
        projects: this.#options.library.projectsOf(record.id).map((projectId) => refName(projectId, labelOf)),
        usedBy: this.#uses(record, labelOf),
        renders: this.#options.library.rendersOf(record.id).map((render) => ({
          ...render,
          project: refName(render.projectId, labelOf),
        })),
        projectNamesKnown: this.#options.names.known,
      },
    }
  }

  async edit(id: string, patch: { name?: unknown; kind?: unknown }): Promise<AssetEditResponse> {
    if (patch.name !== undefined && (typeof patch.name !== 'string' || !cleanName(patch.name))) {
      return { ok: false, error: copyOf(catalogCopy).emptyName }
    }
    if (patch.kind !== undefined && !isAssetKind(patch.kind)) return { ok: false, error: copyOf(catalogCopy).badKind }
    const updated = this.#options.library.update(id, {
      name: patch.name as string | undefined,
      kind: patch.kind as AssetKind | undefined,
    })
    if (!updated) return { ok: false, error: copyOf(catalogCopy).missing }
    return { ok: true, asset: (await this.detail(id)) as AssetDetail }
  }

  #lockedBy(record: AssetRecord, labelOf: LabelOf) {
    const usedBy = this.#uses(record, labelOf)
    if (!usedBy.length) return null
    const known = this.#options.names.known
    const names = formatList([...new Set(usedBy.map((use) => projectText(use.projectName, known)))])
    return { error: copyOf(catalogCopy).stillUsed(names), usedBy }
  }

  async #protected(ids: readonly string[]) {
    if (!this.#options.hosted) return new Set<string>()
    const check = await this.#options.uses?.view(ids)
    return new Set(!check || check.unanswered.length ? ids : check.uses.map((use) => use.assetId))
  }
  async remove(id: string) {
    return this.#remove(id, await this.#protected([id]))
  }
  async #remove(id: string, protectedIds: ReadonlySet<string>): Promise<AssetDeleteResponse> {
    const { library, derived, gate, names } = this.#options
    const record = library.get(id)
    if (!record) return { ok: true }
    const labelOf = await names.lookup()
    if (library.pinned(id)) return { ok: false, error: copyOf(sourceCopy).pinned, usedBy: [] }
    if (library.downloaded(id)) return { ok: false, error: copyOf(sourceCopy).downloaded, usedBy: [] }
    if (this.#options.sources?.tracking(id)) return { ok: false, error: copyOf(sourceCopy).linked, usedBy: [] }
    if (protectedIds.has(id)) return { ok: false, error: copyOf(sourceCopy).blocked, usedBy: [] }
    const locked = this.#lockedBy(record, labelOf)
    if (locked) return { ok: false, ...locked }
    try {
      await gate.write(async () => {
        library.remove(
          id,
          () => record.preservation !== 'external' && rmSync(gate.path(record.fileKey), { force: true }),
        )
      })
    } catch (error) {
      const taken = this.#lockedBy(record, labelOf)
      if (taken) return { ok: false, ...taken }
      return {
        ok: false,
        error: isMovingError(error)
          ? STORAGE_MOVING()
          : withDetail(copyOf(catalogCopy).deleteFailed, (error as Error).message),
        usedBy: [],
      }
    }
    await derived.forget(record)
    return { ok: true }
  }

  async deletePlan(ids: readonly string[]): Promise<DeletePlan> {
    const { library, names, uses } = this.#options
    const labelOf = await names.lookup()
    const plan: DeletePlan = {
      free: [],
      renders: [],
      used: { uses: [], unanswered: uses ? [] : NOT_ASKED(), projectNamesKnown: names.known },
      locked: [],
      names: {},
    }
    const open: string[] = []
    for (const id of new Set(ids)) {
      const record = library.get(id)
      if (!record) continue
      plan.names[id] = record.name
      if (record.kind === 'render' || library.rendersOf(id).length) plan.renders.push(id)
      const usedBy = this.#uses(record, labelOf)
      if (usedBy.length) plan.locked.push({ id, name: record.name, usedBy })
      else if (library.pinned(id) || library.downloaded(id)) {
        plan.offline ??= []
        plan.offline.push(id)
      } else if (this.#options.sources?.tracking(id)) {
        plan.tracked ??= []
        plan.tracked.push(id)
      } else open.push(id)
    }
    if (uses && open.length) plan.used = (await uses.view(open)) satisfies AssetUsesResponse
    const inUse = new Set(plan.used.uses.map((use) => use.assetId))
    plan.free = this.#options.hosted && plan.used.unanswered.length ? [] : open.filter((id) => !inUse.has(id))
    return plan
  }

  removeMany(ids: readonly string[]): Promise<AssetsDeleteResponse> {
    const { library } = this.#options
    return library.together(async () => {
      const protectedIds = await this.#protected(ids)
      const result: AssetsDeleteResponse = { deleted: [], kept: [] }
      for (const id of new Set(ids)) {
        const name = library.get(id)?.name ?? id
        const answer = await this.#remove(id, protectedIds).catch((error: Error) => ({
          ok: false as const,
          error: error.message,
        }))
        if (answer.ok) result.deleted.push(id)
        else result.kept.push({ id, name, error: answer.error })
      }
      return result
    })
  }
}
