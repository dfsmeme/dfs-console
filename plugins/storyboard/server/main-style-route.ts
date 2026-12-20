import {
  copyOf,
  MainStyleChange,
  type MainStyleResult,
  type MainStyleState,
  STORYBOARD_MAIN_STYLE_PATH,
  type Storyboard,
} from '@dfs/contracts'
import { ownerParam } from '@dfs/plugin-server/owners'
import { Hono } from 'hono'
import type { WriteResponse } from '../shared/api.ts'
import { setMainStyleCopy } from './copy/set-main-style.ts'
import type { Service } from './service.ts'

const NO_CACHE = { 'Cache-Control': 'no-store' }
const ROUTE = `/${STORYBOARD_MAIN_STYLE_PATH.slice('api/'.length)}`

type MainStyleService = Pick<Service, 'board' | 'readOnlyReason' | 'learnStyles' | 'style' | 'write'>

export function mainStyleState(service: Pick<MainStyleService, 'board' | 'readOnlyReason'>): MainStyleState {
  const board: Storyboard = service.board
  const { style } = board
  return {
    version: board.version,
    main: style.main,
    noMain: style.noMain,
    freedom: style.freedom ?? 'balanced',
    brandIds: style.styleIds,
    inheritedFrom: board.inheritedStyle ? { name: board.inheritedStyle.name } : null,
    panels: board.panels.length,
    readOnly: service.readOnlyReason,
  }
}

function problemOf(service: MainStyleService, id: string) {
  const copy = copyOf(setMainStyleCopy)
  const style = service.style(id)
  if (style.deleted) return copy.deleted
  if (style.brand) return copy.brand
  if (style.curating) return copy.curating
  if (style.problem) return style.problem
  return null
}

function resultOf(service: MainStyleService, written: WriteResponse): MainStyleResult {
  const state = mainStyleState(service)
  return written.ok ? { ok: true, state } : { ok: false, conflict: written.conflict, error: written.error, state }
}

export async function setMainStyle(service: MainStyleService, owner: string, change: MainStyleChange) {
  const board = service.board
  const state = mainStyleState(service)
  if (board.version !== change.version)
    return { ok: false, conflict: true, error: copyOf(setMainStyleCopy).changed, state } satisfies MainStyleResult
  await service.learnStyles([change.main])
  const problem = problemOf(service, change.main)
  if (problem) return { ok: false, conflict: false, error: problem, state } satisfies MainStyleResult
  const was = board.style
  const freedom = change.freedom === (was.freedom ?? 'balanced') ? was.freedom : change.freedom
  const style = {
    ...was,
    main: change.main,
    noMain: false,
    styleIds: was.styleIds.filter((id: string) => id !== change.main),
    ...(freedom ? { freedom } : {}),
  }
  const op = { op: 'update_board', version: change.version, style }
  return resultOf(service, service.write(owner, [op], copyOf(setMainStyleCopy).label))
}

export function mainStyleRoutes(service: MainStyleService) {
  return new Hono()
    .get(ROUTE, (c) => c.json(mainStyleState(service), 200, NO_CACHE))
    .post(ROUTE, async (c) => {
      const parsed = MainStyleChange.safeParse(await c.req.json().catch(() => null))
      if (!parsed.success) return c.json({ error: copyOf(setMainStyleCopy).needChange }, 400)
      const result = await setMainStyle(service, ownerParam(c.req.query('owner')), parsed.data)
      return c.json(result, 200, NO_CACHE)
    })
}
