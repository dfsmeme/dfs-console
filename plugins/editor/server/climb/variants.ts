import { rm } from 'node:fs/promises'
import path from 'node:path'
import type { EngineProject } from '@dfs/contracts'
import type { RemotionCapture } from '../checks/remotion.ts'
import { describeFailure } from '../frames/bundle-problems.ts'
import { FrameGrabber } from '../frames/grabber.ts'
import { cacheDirFor } from '../project.ts'
import { describeRepo } from '../repo.ts'

interface Opened {
  root: string
  grabber: FrameGrabber
  cacheDir: string
  capture: RemotionCapture
}

export interface VariantOptions {
  maxImageSide(): number
}

export class RemotionVariants {
  readonly #options: VariantOptions
  readonly #open = new Map<string, Opened>()

  constructor(options: VariantOptions) {
    this.#options = options
  }

  open(root: string, project: EngineProject): Opened | string {
    const key = JSON.stringify([path.resolve(root), project.dir])
    const known = this.#open.get(key)
    if (known) return known
    const described = describeRepo(root, project.dir)
    if (!described.ok) return described.problem.message
    const { layout } = described
    const cacheDir = cacheDirFor(layout.key)
    const grabber = new FrameGrabber({
      layout,
      cacheDir,
      missingDependencies: () => [],
      maxImageSide: () => this.#options.maxImageSide(),
    })
    const opened: Opened = {
      root: path.resolve(root),
      grabber,
      cacheDir,
      capture: {
        publicDir: layout.publicDir,
        describeFailure: (result) => describeFailure(result.failure),
        spans: (request, timeoutMs) => grabber.checkSpans(request, timeoutMs),
        render: (request, timeoutMs) => grabber.checkRender(request, timeoutMs),
      },
    }
    this.#open.set(key, opened)
    return opened
  }

  async release(root: string) {
    const resolved = path.resolve(root)
    for (const [key, opened] of this.#open) {
      if (opened.root !== resolved) continue
      this.#open.delete(key)
      await opened.grabber.close().catch(() => {})
      await rm(opened.cacheDir, { recursive: true, force: true }).catch(() => {})
    }
  }

  async close() {
    await Promise.all(
      [...new Set([...this.#open.values()].map((opened) => opened.root))].map((root) => this.release(root)),
    )
  }
}
