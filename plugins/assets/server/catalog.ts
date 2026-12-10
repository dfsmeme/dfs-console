import { rm } from 'node:fs/promises'
import {
  ASSET_KINDS,
  type AssetBrief,
  type AssetBriefsResponse,
  type AssetContent,
  type AssetKind,
  type AssetRefsResponse,
  copyOf,
  formatList,
} from '@dfs/contracts'
import type {
  AssetDeleteResponse,
  AssetDetail,
  AssetEditResponse,
  AssetItem,
  AssetList,
  AssetUse,
  ProjectLabel,
  ProjectRefName,
} from '../shared/api.ts'
import { withDetail } from '../shared/error-detail.ts'
import { projectText } from '../shared/project-text.ts'
import { catalogCopy } from './copy/catalog.ts'
import type { DerivedFiles } from './derive.ts'
import type { AssetFilter, AssetRecord, Library, ProjectRef } from './library.ts'
import { cleanName } from './library.ts'
import { originalPlayable } from './probe.ts'
import type { ProjectNames } from './projects.ts'
import { isMovingError, STORAGE_MOVING, type StorageGate } from './storage.ts'

export interface CatalogOptions {
  library: Library
  derived: DerivedFiles
  names: ProjectNames
  gate: StorageGate
}

type LabelOf = (id: string | null) => ProjectLabel | null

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

  item(record: AssetRecord, labelOf: LabelOf): AssetItem {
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
      hash: record.hash,
      ext: record.ext,
      folderPath: record.folderPath,
      media: record.media,
      projectName: project?.name ?? null,
      projectDir: project?.dir ?? null,
      imported: record.sourcePath !== null,
      originalPlayable: originalPlayable(record.media, record.ext, record.info),
      derived: this.#options.derived.status(record),
    }
  }

  brief(record: AssetRecord, labelOf: LabelOf): AssetBrief {
    const {
      media: _media,
      derived: _derived,
      projectDir: _projectDir,
      imported: _imported,
      folderPath: _folderPath,
      ...brief
    } = this.item(record, labelOf)
    return brief
  }

  async inFolder(folder: string): Promise<AssetItem[]> {
    const labelOf = await this.#options.names.lookup()
    return this.#options.library.inFolder(folder).map((record) => this.item(record, labelOf))
  }

  async registerRefs(projectId: string, refs: readonly ProjectRef[]): Promise<AssetRefsResponse> {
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

  async content(id: string): Promise<AssetContent> {
    const record = this.#options.library.get(id)
    if (!record) return { asset: null, localPath: null }
    const labelOf = await this.#options.names.lookup()
    const { gate } = this.#options
    return {
      asset: this.brief(record, labelOf),
      localPath: gate.config.kind === 'local' ? gate.path(record.fileKey) : null,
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

  async list(filter: AssetFilter, current: string | null): Promise<AssetList> {
    const { library, names } = this.#options
    const labelOf = await names.lookup()
    const { records, total } = library.list(filter)
    const counts = library.projectCounts()
    if (filter.project && !counts.some((entry) => entry.projectId === filter.project)) {
      counts.push({ projectId: filter.project, count: 0 })
    }
    const projects = counts
      .map((entry) => ({ ...refName(entry.projectId, labelOf), count: entry.count }))
      .sort(byProjectName)
    return {
      assets: records.map((record) => this.item(record, labelOf)),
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

  async detail(id: string): Promise<AssetDetail | null> {
    const record = this.#options.library.get(id)
    if (!record) return null
    const labelOf = await this.#options.names.lookup()
    return {
      ...this.item(record, labelOf),
      info: record.info,
      sourcePath: record.sourcePath,
      projects: this.#options.library.projectsOf(record.id).map((projectId) => refName(projectId, labelOf)),
      usedBy: this.#uses(record, labelOf),
      renders: this.#options.library.rendersOf(record.id).map((render) => ({
        ...render,
        project: refName(render.projectId, labelOf),
      })),
      projectNamesKnown: this.#options.names.known,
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

  async remove(id: string): Promise<AssetDeleteResponse> {
    const { library, derived, gate } = this.#options
    const record = library.get(id)
    if (!record) return { ok: true }
    const usedBy = this.#uses(record, await this.#options.names.lookup())
    if (usedBy.length) {
      const known = this.#options.names.known
      const names = formatList([...new Set(usedBy.map((use) => projectText(use.projectName, known)))])
      return { ok: false, error: copyOf(catalogCopy).stillUsed(names), usedBy }
    }
    try {
      await gate.write(async () => {
        library.remove(id)
        await rm(gate.path(record.fileKey), { force: true })
      })
    } catch (error) {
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
}
