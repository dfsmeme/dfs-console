import { describe, expect, it } from 'vitest'
import { hostDirOf, processTable } from './host-dir.ts'

const table = processTable(`
    1     0 /sbin/launchd
  100     1 /Applications/ChatGPT.app/Contents/MacOS/ChatGPT
  200   100 /Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex
  300   200 /Applications/My Apps/dfs-console.app/Contents/MacOS/dfs-console
  400   300 node
  500   100 node
`)
const dirs = { ...table, dir: (pid: number) => `/dir/${pid}` }

describe('Codex 程序自己的目录', () => {
  it('往上找到 codex 为止，中间隔着外壳也行', async () => {
    expect(await hostDirOf(300, dirs)).toBe('/dir/200')
    expect(await hostDirOf(400, dirs)).toBe('/dir/200')
    expect(table.name(300)).toBe('dfs-console')
  })

  it('不是 Codex 开的就不知道', async () => {
    expect(await hostDirOf(500, dirs)).toBeNull()
    expect(await hostDirOf(999, dirs)).toBeNull()
  })
})
