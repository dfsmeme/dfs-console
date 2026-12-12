import { execFile } from 'node:child_process'
import { realpath } from 'node:fs/promises'
import path from 'node:path'
import { ClimbCaptureRequest, type ClimbScopeResponse, copyOf } from '@dfs/contracts'
import { climbRoutesCopy } from '../copy/climb/routes.ts'
import type { PanelsSource } from '../panels.ts'
import type { ClimbCaptures } from './capture.ts'
import { scopeItems } from './plan.ts'

export const CLIMB_SCOPE_PATH = '/api/climb/scope'
export const CLIMB_CAPTURE_PATH = '/api/climb/capture'
export const ROOT_OUTSIDE = (): string => copyOf(climbRoutesCopy).badRoot

export type ClimbReply = { status: number; body: unknown }

export async function climbScope(panels: PanelsSource): Promise<ClimbScopeResponse> {
  const result = await panels()
  if (!result.ok) return { items: [], problem: copyOf(climbRoutesCopy).noBoard(result.error) }
  return {
    items: scopeItems(result.board),
    problem: result.board.panels.length ? null : copyOf(climbRoutesCopy).noPanels,
  }
}

function commonDir(dir: string) {
  return new Promise<string | null>((resolve) => {
    execFile(
      'git',
      ['rev-parse', '--git-common-dir'],
      { windowsHide: true, cwd: dir, timeout: 10_000 },
      (error, stdout) => {
        if (error) return resolve(null)
        realpath(path.resolve(dir, stdout.trim())).then(resolve, () => resolve(null))
      },
    )
  })
}

export async function sameRepository(root: string, repoDir: string) {
  if (!path.isAbsolute(root)) return null
  const real = await realpath(root).catch(() => null)
  if (!real) return null
  const [mine, theirs] = await Promise.all([commonDir(repoDir), commonDir(real)])
  return mine !== null && mine === theirs ? real : null
}

export async function climbCapture(captures: ClimbCaptures, body: unknown, repoDir: string): Promise<ClimbReply> {
  const parsed = ClimbCaptureRequest.safeParse(body)
  if (!parsed.success) return { status: 400, body: { error: copyOf(climbRoutesCopy).needFields } }
  const root = await sameRepository(parsed.data.root, repoDir)
  if (!root) return { status: 400, body: { error: ROOT_OUTSIDE() } }
  return { status: 200, body: await captures.request({ ...parsed.data, root }) }
}
