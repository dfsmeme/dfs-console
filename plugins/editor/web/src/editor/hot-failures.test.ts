import { describe, expect, it } from 'vitest'
import {
  forwardHotEvents,
  HOT_PRUNE_EVENT,
  HOT_UPDATE_EVENT,
  HotFailures,
  type HotUpdate,
  pruneUnreachable,
  servedStatus,
  updateUrl,
} from './hot-failures'

const ROOT: HotUpdate = {
  type: 'js-update',
  path: '/@fs/repo/remotion/src/Root.tsx',
  acceptedPath: '/@fs/repo/remotion/src/Root.tsx',
  timestamp: 100,
}

const CUES: HotUpdate = {
  type: 'js-update',
  path: '\0virtual-data.js',
  acceptedPath: '\0virtual-data.js',
  timestamp: 100,
}

function setup(broken: Set<string>, gone: Set<string> = new Set()) {
  const loaded: string[] = []
  let reloads = 0
  let clock = 1000
  const failures = new HotFailures({
    base: '/projects/p1/plugins/editor/',
    repoDir: () => '/repo',
    load: async (url) => {
      loaded.push(url)
      if ([...gone].some((part) => url.includes(part)))
        throw new TypeError('Failed to fetch dynamically imported module')
      if ([...broken].some((part) => url.includes(part))) throw new Error('第 a2 句里没有「Token」')
    },
    status: async (url) => ([...gone].some((part) => url.includes(part)) ? 404 : 200),
    reload: () => {
      reloads += 1
    },
    now: () => ++clock,
    locate: async () => ({ file: 'remotion/src/chapters/tokenizer.tsx', line: 15, column: 9, frame: null }),
  })
  return { failures, loaded, reloads: () => reloads }
}

describe('HotFailures', () => {
  it('builds the same module address Vite imports for an update', () => {
    expect(updateUrl('/projects/p1/plugins/editor/', ROOT, 100)).toBe(
      '/projects/p1/plugins/editor/@fs/repo/remotion/src/Root.tsx?t=100',
    )
    expect(updateUrl('/', { acceptedPath: '/src/a.ts?raw', explicitImportRequired: true }, 7)).toBe(
      '/src/a.ts?import&t=7&raw',
    )
  })

  it('addresses a virtual module the way Vite does instead of sending the raw id', () => {
    expect(updateUrl('/projects/p1/plugins/editor/', CUES, 100)).toBe(
      '/projects/p1/plugins/editor/@id/__x00__virtual-data.js?t=100',
    )
    expect(updateUrl('/', { acceptedPath: 'virtual:dfs-x?raw' }, 3)).toBe('/@id/virtual:dfs-x?t=3&raw')
    expect(updateUrl('/', { acceptedPath: '/@id/__x00__virtual-other.js' }, 4)).toBe('/@id/__x00__virtual-other.js?t=4')
  })

  it('checks a data table through its served address and notices when it fails to load', async () => {
    const { failures, loaded } = setup(new Set(['virtual-data.js']), new Set(['\0', '%00']))
    await failures.afterUpdate([CUES])
    expect(loaded).toEqual(['/projects/p1/plugins/editor/@id/__x00__virtual-data.js?t=100'])
    expect(failures.failures).toMatchObject([{ path: CUES.acceptedPath, message: '第 a2 句里没有「Token」' }])
  })

  it('takes a data table that loads after a write as fine', async () => {
    const { failures, loaded, reloads } = setup(new Set(), new Set(['\0', '%00']))
    await failures.afterUpdate([CUES])
    expect(loaded).toHaveLength(1)
    expect(failures.failures).toEqual([])
    expect(reloads()).toBe(0)
  })

  it('notices an update whose module threw while loading and says where', async () => {
    const broken = new Set(['Root.tsx?t=100'])
    const { failures, loaded } = setup(broken)
    await failures.afterUpdate([ROOT, { ...ROOT, type: 'css-update' }])
    expect(loaded).toEqual(['/projects/p1/plugins/editor/@fs/repo/remotion/src/Root.tsx?t=100'])
    expect(failures.failures).toEqual([
      {
        path: ROOT.acceptedPath,
        message: '第 a2 句里没有「Token」',
        stack: expect.stringContaining('Error'),
        location: { file: 'remotion/src/chapters/tokenizer.tsx', line: 15, column: 9, frame: null },
      },
    ])
  })

  it('lists a cause once when several updated modules fail on it', async () => {
    const { failures } = setup(new Set(['Root.tsx', 'Main.tsx']))
    await failures.afterUpdate([
      ROOT,
      { ...ROOT, path: '/@fs/repo/remotion/src/Main.tsx', acceptedPath: '/@fs/repo/remotion/src/Main.tsx' },
    ])
    expect(failures.failures).toHaveLength(1)
  })

  it('tries the failed modules again after later changes and reloads the view once they load', async () => {
    const broken = new Set(['Root.tsx'])
    const { failures, loaded, reloads } = setup(broken)
    await failures.afterUpdate([ROOT])
    await failures.afterUpdate([{ ...ROOT, acceptedPath: '/@fs/repo/remotion/src/Main.tsx', timestamp: 200 }])
    expect(loaded.at(-1)).toMatch(/Root\.tsx\?t=100\d$/)
    expect(reloads()).toBe(0)
    expect(failures.failures).toHaveLength(1)
    broken.clear()
    await failures.recheck()
    expect(reloads()).toBe(1)
  })

  it('takes the page the server falls back to for a missing module as gone', () => {
    expect(servedStatus(200, 'text/html')).toBe(404)
    expect(servedStatus(200, 'text/javascript')).toBe(200)
    expect(servedStatus(500, 'text/html')).toBe(500)
  })

  it('does not count a module whose file was deleted', async () => {
    const { failures, reloads } = setup(new Set(), new Set(['extra.tsx']))
    await failures.afterUpdate([
      {
        ...ROOT,
        path: '/@fs/repo/remotion/src/chapters/extra.tsx',
        acceptedPath: '/@fs/repo/remotion/src/chapters/extra.tsx',
      },
    ])
    expect(failures.failures).toEqual([])
    await failures.recheck()
    expect(reloads()).toBe(0)
  })

  it('stops waiting for a failed module once its file is gone', async () => {
    const broken = new Set(['Root.tsx'])
    const gone = new Set<string>()
    const { failures, reloads } = setup(broken, gone)
    await failures.afterUpdate([ROOT])
    expect(failures.failures).toHaveLength(1)
    gone.add('Root.tsx')
    await failures.recheck()
    expect(reloads()).toBe(1)
  })

  it('does nothing when every update loaded', async () => {
    const { failures, reloads } = setup(new Set())
    await failures.afterUpdate([ROOT])
    await failures.recheck()
    expect(failures.failures).toEqual([])
    expect(reloads()).toBe(0)
  })

  it('tells the runtime which modules the entry no longer reaches after an update', async () => {
    const target = new EventTarget()
    const seen: string[][] = []
    target.addEventListener(HOT_PRUNE_EVENT, (event) =>
      seen.push((event as CustomEvent<{ paths: string[] }>).detail.paths),
    )
    expect(
      await pruneUnreachable(async () => ({ paths: ['/@fs/repo/remotion/src/chapters/old.tsx', 3] }), target),
    ).toEqual(['/@fs/repo/remotion/src/chapters/old.tsx'])
    expect(await pruneUnreachable(async () => ({ paths: [] }), target)).toEqual([])
    expect(await pruneUnreachable(async () => Promise.reject(new Error('offline')), target)).toEqual([])
    expect(seen).toEqual([['/@fs/repo/remotion/src/chapters/old.tsx']])
  })

  it('passes hot updates and pruned modules on to the project runtime as window events', () => {
    const handlers = new Map<string, (payload: unknown) => void>()
    const hot = { on: (event: string, handler: (payload: unknown) => void) => handlers.set(event, handler) }
    const target = new EventTarget()
    const seen: string[] = []
    target.addEventListener(HOT_UPDATE_EVENT, (event) => {
      const detail = (event as CustomEvent<{ timestamp: number; paths: string[] }>).detail
      seen.push(`update ${detail.timestamp} ${detail.paths.join(',')}`)
    })
    target.addEventListener(HOT_PRUNE_EVENT, (event) =>
      seen.push(`prune ${(event as CustomEvent<{ paths: string[] }>).detail.paths.join(',')}`),
    )
    forwardHotEvents(hot as unknown as NonNullable<ImportMeta['hot']>, target)
    handlers.get('vite:beforeUpdate')?.({
      type: 'update',
      updates: [ROOT, { ...ROOT, path: '/@fs/repo/remotion/src/Main.tsx' }],
    })
    handlers.get('vite:beforePrune')?.({ type: 'prune', paths: ['/@fs/repo/remotion/src/chapters/example.tsx'] })
    expect(seen).toEqual([
      'update 100 /@fs/repo/remotion/src/Root.tsx,/@fs/repo/remotion/src/Main.tsx',
      'prune /@fs/repo/remotion/src/chapters/example.tsx',
    ])
  })
})
