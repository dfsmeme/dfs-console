import { expect, it } from 'vitest'
import { codexPluginActions } from './codex-plugin.ts'

it('只认约定的动作，一个做完再做下一个，自动更新失败只记日志', async () => {
  const ran: string[] = []
  const lines: string[] = []
  let running = 0
  const plugin = codexPluginActions({
    run: async (action) => {
      expect(running++).toBe(0)
      await new Promise((done) => setTimeout(done, 1))
      running--
      ran.push(action)
      if (action === 'refresh') throw new Error('codex 失败')
      return JSON.stringify({ state: action })
    },
    log: (line) => lines.push(line),
  })
  for (const value of ['refresh', 'mcp', '--data=/x', null]) await expect(plugin.act(value)).rejects.toThrow()
  const all = await Promise.all([plugin.act('install'), plugin.refresh(), plugin.act('status')])
  expect(all[0]).toEqual({ state: 'install' })
  expect(ran).toEqual(['install', 'refresh', 'status'])
  expect(lines).toEqual(['codex 失败'])
})
