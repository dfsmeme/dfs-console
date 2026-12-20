import { EventEmitter } from 'node:events'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { newProjectId } from '@dfs/contracts'
import type { BrowserWindow, WebContents } from 'electron'
import { expect, it, vi } from 'vitest'
import { allowFileReveal } from './reveal-file.ts'
import { allowShowWindow } from './show-window.ts'

it('只有这个窗口同源的主框架能叫出窗口', () => {
  let handler: (event: unknown) => void = () => {}
  const mainFrame = { origin: 'http://127.0.0.1:1' }
  const contents = { mainFrame, ipc: { handle: (_channel: string, run: typeof handler) => (handler = run) } }
  const show = vi.fn()
  let origin: string | null = 'http://127.0.0.1:1'
  allowShowWindow(contents as unknown as WebContents, () => origin, show)
  handler({ senderFrame: mainFrame })
  expect(show).toHaveBeenCalledTimes(1)
  for (const senderFrame of [null, { origin: 'http://127.0.0.1:1' }]) expect(() => handler({ senderFrame })).toThrow()
  origin = 'http://127.0.0.1:2'
  expect(() => handler({ senderFrame: mainFrame })).toThrow()
  expect(show).toHaveBeenCalledTimes(1)
})

it('定位只接受当前会话工程内的文件，等待工作台时失焦或切页即失效', async ({ onTestFinished }) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'reveal-')))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const path = '打开 网页.bat'
  writeFileSync(join(dir, path), '')
  const projectId = newProjectId()
  const mainFrame = { origin: 'http://127.0.0.1:1' }
  const fetch = vi.fn(async () => Response.json({ dir }))
  let handler: (event: unknown, value: unknown) => Promise<boolean>
  const contents = Object.assign(new EventEmitter(), {
    mainFrame,
    getURL: () => `${mainFrame.origin}/t/thr_one`,
    session: { fetch },
    ipc: {
      handle: (_channel: string, run: typeof handler) => {
        handler = run
      },
    },
  })
  const host = Object.assign(new EventEmitter(), {
    webContents: contents,
    isDestroyed: () => false,
    isVisible: () => true,
    isFocused: () => true,
  })
  const show = vi.fn()
  allowFileReveal(host as unknown as BrowserWindow, () => mainFrame.origin, show)
  const request = (name = path, id: string = projectId) =>
    handler({ senderFrame: mainFrame }, { projectId: id, path: name })
  for (const bad of ['../file', '/tmp/file', 'C:/file', '\\\\server\\share', '']) expect(await request(bad)).toBe(false)
  expect(await request(path, `remote~peer~${projectId}`)).toBe(false)
  expect(fetch).not.toHaveBeenCalled()
  for (const switchAway of [
    () => host.emit('blur'),
    () => contents.emit('did-start-navigation', { isMainFrame: true }),
  ]) {
    const pending = request()
    switchAway()
    expect(await pending).toBe(false)
  }
  expect(await request('missing')).toBe(false)
  expect(await request()).toBe(true)
  expect(show.mock.calls).toEqual([[join(dir, path)]])
})
