import { bothOf } from '@dfs/contracts'
import { CONSOLE_MCP_NAME, type PluginWindowStatus, THREAD_WINDOW, type ThreadItem } from '../../../shared/api'
import { childThreadsCopy } from '../copy/lib/child-threads'

export const THREAD_WINDOW_KEY = 'thread'
export const THREAD_WINDOW_SUFFIX = THREAD_WINDOW.slice(CONSOLE_MCP_NAME.length + 1)
export const THREAD_WINDOW_NAME = bothOf(childThreadsCopy, 'threadWindow')
export const THREAD_WINDOW_ICON = 'message-square'

export const THREAD_WINDOW_STATUS: PluginWindowStatus = {
  id: THREAD_WINDOW,
  name: THREAD_WINDOW_NAME,
  icon: THREAD_WINDOW_ICON,
  viewUrl: '',
  key: THREAD_WINDOW_KEY,
  newTab: false,
  files: null,
}

export const DELEGATE_TOOL = 'console/delegate_task'

export interface DelegatedTask {
  task: string | null
  title: string | null
  provider: string | null
  model: string | null
  taskId: string | null
  threadId: string | null
  branch: string | null
}

function fieldsOf(text: string): Record<string, unknown> {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return {}
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1))
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function textField(fields: Record<string, unknown>, key: string) {
  const value = fields[key]
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

export function delegatedTask(item: ThreadItem): DelegatedTask | null {
  if (item.type !== 'tool' || item.name !== DELEGATE_TOOL) return null
  const input = fieldsOf(item.input)
  const output = fieldsOf(item.output)
  const threadId = textField(output, 'threadId')
  const worktree = output.worktree
  return {
    task: textField(input, 'task'),
    title: textField(output, 'title') ?? textField(input, 'title'),
    provider: textField(output, 'provider') ?? textField(input, 'provider'),
    model: textField(output, 'model') ?? textField(input, 'model'),
    taskId: textField(output, 'taskId'),
    threadId: threadId?.startsWith('thr_') ? threadId : null,
    branch: worktree && typeof worktree === 'object' ? textField(worktree as Record<string, unknown>, 'branch') : null,
  }
}
