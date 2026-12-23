import { stat } from 'node:fs/promises'
import path from 'node:path'
import {
  type AddProjectAssetRequest,
  type AddProjectAssetResponse,
  AssetId,
  copyOf,
  type EditDoc,
  type EngineProject,
  isRemoteThread,
  ROOT_ENGINE_DIR,
  STORYBOARD_BRIEF_PATH,
  STORYBOARD_PLUGIN_ID,
  StoryboardBrief,
  type StoryboardMaterial,
  type ToolFileWrite,
  type WebVideo,
} from '@dfs/contracts'
import type { Worktree } from '../agent-frames.ts'
import { editCopy } from '../copy/edit.ts'
import type { HostClient } from '../host-client.ts'
import { type MediaProber, probeMedia } from '../media-info.ts'
import { type CutFile, type RoughCut, roughCut } from './rough-cut.ts'
import { loadEdit, loadVideo, type SavedEdit, saveEdit } from './store.ts'

const say = () => copyOf(editCopy)
const IMAGE_FILE = /\.(?:png|jpe?g|webp|gif|avif|bmp|svg)$/i
const BRIEF_MS = 5000

export interface EditCaller {
  threadId?: string | null
  writes?: ToolFileWrite[] | undefined
}

export interface EditPlace {
  engineDir: string
  repoDir: string
  worktree: string | null
  project: EngineProject
}

export interface EditSnapshot {
  place: EditPlace
  doc: EditDoc
  revision: string
  video: WebVideo
}

export interface EditServiceOptions {
  repoDir: string
  project(): EngineProject | null
  worktree(threadId: string): Promise<Worktree>
  addAsset(
    request: AddProjectAssetRequest,
    caller: { threadId: string | null; writes?: ToolFileWrite[] | undefined },
  ): Promise<AddProjectAssetResponse>
  board(): Promise<StoryboardBrief>
  probe?: MediaProber
}

export class EditProblem extends Error {}

export function storyboardSource(host: HostClient | null, projectId: () => Promise<string | null>) {
  return async () => {
    const id = host ? await projectId() : null
    if (!host || !id) throw new EditProblem(say().noBoard)
    const body = await host.json<unknown>(id, STORYBOARD_PLUGIN_ID, STORYBOARD_BRIEF_PATH, {
      signal: AbortSignal.timeout(BRIEF_MS),
    })
    const board = StoryboardBrief.parse(body)
    if (board.problem) throw new EditProblem(board.problem)
    return board
  }
}

export class EditService {
  readonly #options: EditServiceOptions

  constructor(options: EditServiceOptions) {
    this.#options = options
  }

  async place(threadId?: string | null): Promise<EditPlace> {
    const project = this.#options.project()
    if (project?.engine !== 'web') throw new EditProblem(say().onlyWeb)
    const { repoDir } = this.#options
    if (threadId && !isRemoteThread(threadId)) {
      const tree = await this.#options.worktree(threadId)
      if (!tree.ok) throw new EditProblem(tree.error)
      if (tree.dir)
        return { repoDir: tree.dir, worktree: tree.dir, engineDir: path.join(tree.dir, project.dir), project }
    }
    return { repoDir, worktree: null, engineDir: path.join(repoDir, project.dir), project }
  }

  async read(threadId?: string | null): Promise<EditSnapshot> {
    const place = await this.place(threadId)
    const [edit, page] = await Promise.all([loadEdit(place.engineDir), loadVideo(place.engineDir)])
    if (!page.ok) throw new EditProblem(page.error)
    if (!edit.ok) throw new EditProblem(edit.error)
    return { place, doc: edit.doc, revision: edit.revision, video: page.video }
  }

  async save(
    write: { revision: string; doc: unknown; duration?: number | null },
    caller: EditCaller = {},
  ): Promise<SavedEdit> {
    const place = await this.place(caller.threadId)
    const { dir } = place.project
    const prefix = dir === ROOT_ENGINE_DIR ? '' : `${dir}/`
    return saveEdit(place.engineDir, write, caller.writes ? { prefix, files: caller.writes } : undefined)
  }

  async missing(doc: EditDoc, place: EditPlace) {
    const files = new Set(
      doc.layers.flatMap((layer) => ('src' in layer ? [layer.src] : layer.kind === 'motion' ? [layer.module] : [])),
    )
    const gone = await Promise.all(
      [...files].map(async (file) => {
        const places = [place.engineDir, path.join(this.#options.repoDir, place.project.dir)]
        const found = await Promise.all(places.map((dir) => isFile(path.join(dir, file))))
        return found.includes(true) ? null : file
      }),
    )
    return gone.filter((file): file is string => file !== null)
  }

  async #filesOf(board: StoryboardBrief, place: EditPlace, caller: EditCaller) {
    const refs = new Map<string, NonNullable<StoryboardMaterial['ref']>>()
    for (const { lines, materials } of board.panels) {
      for (const { take } of lines) if (take) refs.set(take.assetId, { kind: 'asset', assetId: take.assetId })
      for (const { ref } of materials) if (ref) refs.set(ref.kind === 'asset' ? ref.assetId : ref.path, ref)
    }
    const found = new Map<string, CutFile | string>()
    for (const [key, ref] of refs) found.set(key, await this.#fileOf(ref, place, caller))
    return found
  }

  async #fileOf(
    ref: NonNullable<StoryboardMaterial['ref']>,
    place: EditPlace,
    caller: EditCaller,
  ): Promise<CutFile | string> {
    let repoPath = ref.kind === 'file' ? ref.path : ''
    if (ref.kind === 'asset') {
      const added = await this.#options.addAsset(
        { assetId: AssetId.parse(ref.assetId), adopt: 'engine' },
        { threadId: caller.threadId ?? null, writes: caller.writes },
      )
      if (!added.ok) return added.error
      repoPath = added.path
    }
    const src = path.relative(place.project.dir, repoPath).split(path.sep).join('/')
    if (src.startsWith('../')) return say().outside
    const file = path.join(ref.kind === 'asset' ? this.#options.repoDir : place.repoDir, repoPath)
    if (!(await isFile(file))) return say().gone
    if (IMAGE_FILE.test(src)) return { src, kind: 'image', duration: null }
    const probed = await (this.#options.probe ?? probeMedia)(file)
    if (!probed.hasVideo && !probed.hasAudio) return say().notMedia
    return { src, kind: probed.hasVideo ? 'video' : 'audio', duration: probed.duration }
  }

  async start(captions: boolean, caller: EditCaller = {}): Promise<{ saved: SavedEdit; cut: RoughCut }> {
    const now = await this.read(caller.threadId)
    if (now.doc.layers.length) throw new EditProblem(say().hasLayers)
    const board = await this.#options.board()
    if (!board.panels.length) throw new EditProblem(say().emptyBoard)
    const files = await this.#filesOf(board, now.place, caller)
    const cut = roughCut(
      board,
      (ref) => files.get(ref.kind === 'asset' ? ref.assetId : ref.path) ?? say().gone,
      captions,
    )
    const saved = await this.save({ revision: now.revision, doc: cut.doc, duration: cut.duration }, caller)
    return { saved, cut }
  }
}

async function isFile(file: string) {
  return stat(file).then(
    (info) => info.isFile(),
    () => false,
  )
}
