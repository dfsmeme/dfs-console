import { describe, expect, it } from 'vitest'
import { runtimeCommand, takeNodeRuntime } from './node-runtime.ts'

describe('插件用的 node', () => {
  it('在 Electron 里跑时，node 换成 Electron 自己并带上 ELECTRON_RUN_AS_NODE，环境里不再留它', () => {
    const env: Record<string, string | undefined> = { ELECTRON_RUN_AS_NODE: '1', PATH: '/bin' }
    const runtime = takeNodeRuntime(env, '/opt/DFS Console/dfs-console')
    expect(env).toEqual({ PATH: '/bin' })
    expect(runtimeCommand('node', runtime)).toEqual({
      command: '/opt/DFS Console/dfs-console',
      env: { ELECTRON_RUN_AS_NODE: '1' },
    })
    expect(runtimeCommand('tsx', runtime)).toEqual({ command: 'tsx', env: {} })
  })

  it('用 Node 跑时 node 就是当前的 Node', () => {
    const runtime = takeNodeRuntime({}, '/usr/bin/node')
    expect(runtimeCommand('node', runtime)).toEqual({ command: '/usr/bin/node', env: {} })
  })
})
