import path from 'node:path'
import { copyOf, FILE_ACTION_JOB_LINES_LIMIT, type FileActionJob, type FileActionState } from '@dfs/contracts'
import type { FileActionSource } from '@dfs/plugin-server/file-actions'
import { formatBytes } from '../shared/bytes.ts'
import { type CollectItem, type Collector, type CollectView, refusalText } from './collector.ts'
import { fileActionsCopy } from './copy/file-actions.ts'

export const SAVE_FILES = 'save'
export const QUICK_MS = 400

const SETTLED = new Set<CollectItem['state']>(['added', 'stored', 'refused', 'stopped'])

function refusedLines(items: readonly CollectItem[], alone: boolean) {
  const lines = items.flatMap((item) => {
    if (item.state !== 'refused') return []
    const reason = refusalText(item.refusal)
    return [alone ? reason : copyOf(fileActionsCopy).problem(path.posix.basename(item.path), reason)]
  })
  if (lines.length <= FILE_ACTION_JOB_LINES_LIMIT) return lines
  const shown = lines.slice(0, FILE_ACTION_JOB_LINES_LIMIT - 1)
  return [...shown, copyOf(fileActionsCopy).more(lines.length - shown.length)]
}

export function jobOf(view: CollectView): FileActionJob {
  const copy = copyOf(fileActionsCopy)
  const { id, items, ended } = view
  const count = (state: CollectItem['state']) => items.filter((item) => item.state === state).length
  if (!ended) {
    const sizes = copy.progress(formatBytes(view.bytesDone), formatBytes(view.bytesTotal))
    const at = Math.min(items.length, items.filter((item) => SETTLED.has(item.state)).length + 1)
    const lines = items.length > 1 ? [copy.nth(at, items.length, sizes)] : [sizes]
    return { id, ended, tone: 'info', title: copy.running, lines }
  }
  const [added, stored, refused] = [count('added'), count('stored'), count('refused')]
  const lines = refusedLines(items, items.length === 1)
  if (view.stopped) return { id, ended, tone: 'info', title: copy.stopped(added), lines }
  if (refused === items.length) return { id, ended, tone: 'error', title: copy.none, lines }
  if (refused) return { id, ended, tone: 'warning', title: copy.some(added + stored, refused), lines }
  const title = !added ? copy.stored : items.length === 1 ? copy.added : copy.addedMany(added, stored)
  return { id, ended, tone: 'success', title, lines }
}

export class SaveFiles implements FileActionSource {
  readonly #collector: Pick<Collector, 'states' | 'run' | 'wait' | 'view' | 'stop'>

  constructor(collector: Pick<Collector, 'states' | 'run' | 'wait' | 'view' | 'stop'>) {
    this.#collector = collector
  }

  async state(projectId: string, paths: readonly string[]): Promise<FileActionState> {
    const copy = copyOf(fileActionsCopy)
    const states = await this.#collector.states(projectId, paths)
    const state = { enabled: false, label: null, reason: null, job: null }
    if (states.some((each) => each.state === 'ready')) return { ...state, enabled: true }
    for (const each of states)
      if (each.state === 'running') return { ...state, enabled: true, label: copy.running, job: each.job }
    if (states.some((each) => each.state === 'stored')) return { ...state, label: copy.stored }
    const reasons = new Set(states.map((each) => (each.state === 'refused' ? refusalText(each.refusal) : '')))
    return { ...state, reason: reasons.size === 1 ? ([...reasons][0] ?? null) : copy.none }
  }

  async run(projectId: string, paths: readonly string[]) {
    const job = await this.#collector.run(projectId, paths)
    return jobOf((await this.#collector.wait(job.id, QUICK_MS)) ?? job)
  }

  progress(projectId: string, id: string) {
    const view = this.#collector.view(projectId, id)
    return view && jobOf(view)
  }

  async stop(projectId: string, id: string) {
    const view = await this.#collector.stop(projectId, id)
    return view && jobOf(view)
  }
}
