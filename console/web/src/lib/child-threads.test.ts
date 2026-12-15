import { describe, expect, it } from 'vitest'
import { delegatedTask } from './child-threads'

describe('派子任务的工具调用', () => {
  it('从参数和返回里读出子任务、子会话和标题；没派出去的没有子会话', () => {
    const tool = (output: string, status: 'running' | 'completed' | 'failed' = 'completed') =>
      ({
        type: 'tool',
        name: 'console/delegate_task',
        input: '{"task":"设计第 1 条","title":"前半","model":"gpt-5"}',
        output,
        status,
      }) as const
    expect(delegatedTask(tool('{\n  "taskId": "task_1",\n  "threadId": "thr_1",\n  "title": "前半段"\n}'))).toEqual({
      task: '设计第 1 条',
      title: '前半段',
      provider: null,
      model: 'gpt-5',
      taskId: 'task_1',
      threadId: 'thr_1',
      branch: null,
    })
    expect(
      delegatedTask(tool('{"taskId":"task_2","threadId":"thr_2","worktree":{"branch":"dfs/thr_2","dir":"/w/thr_2"}}')),
    ).toMatchObject({ threadId: 'thr_2', branch: 'dfs/thr_2' })
    expect(delegatedTask(tool('', 'running'))).toMatchObject({ title: '前半', threadId: null })
    expect(delegatedTask(tool('子会话最多 3 层', 'failed'))).toMatchObject({ threadId: null })
    expect(delegatedTask({ ...tool(''), name: 'console/thread_send' })).toBeNull()
  })

  it('Antigravity 派的：返回是 agy 存下的原样 JSON，照样读出子会话；名字是 MCP 工具的命令条目不算', () => {
    const output = JSON.stringify(
      {
        taskId: 'task_5c434f78-9ef6-48b6-963a-c206b585596f',
        threadId: 'thr_464e1589-92b7-469e-8938-83b4c0f8df2b',
        title: '设计镜头：第 5–8 条',
        provider: 'antigravity',
        model: 'gemini-4-neon',
        status: 'running',
      },
      null,
      2,
    )
    const input = '{\n  "isolation": "shared",\n  "task": "设计第 5–8 条"\n}'
    expect(
      delegatedTask({ type: 'tool', name: 'console/delegate_task', input, output, status: 'completed' }),
    ).toMatchObject({
      task: '设计第 5–8 条',
      title: '设计镜头：第 5–8 条',
      provider: 'antigravity',
      threadId: 'thr_464e1589-92b7-469e-8938-83b4c0f8df2b',
    })
    expect(
      delegatedTask({
        type: 'command',
        command: 'MCP Tool delegate_task',
        output,
        exitCode: null,
        status: 'completed',
      }),
    ).toBeNull()
  })
})
