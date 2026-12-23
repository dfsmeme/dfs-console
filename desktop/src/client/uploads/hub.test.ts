import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { uploadChannels } from '@dfs/contracts/uploads'
import type { BaseWindow, WebContents } from 'electron'
import { expect, it, vi } from 'vitest'
import { UploadHub } from './hub.ts'

const { handlers, warn } = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  warn: vi.fn(async () => {}),
}))

vi.mock('electron', () => ({
  ipcMain: { handle: handlers.set.bind(handlers) },
  powerMonitor: { on: vi.fn() },
  dialog: { showMessageBox: warn },
}))

it.each([true, false])('上传桥明示能力，旧页面取消单件时由桌面提示且不发删除，本机窗口 %s', async (local) => {
  const dir = mkdtempSync(join(tmpdir(), 'dfs-upload-bridge-'))
  const origin = 'https://host.invalid'
  const contents = { mainFrame: { origin } } as WebContents
  const window = {} as BaseWindow
  const request = vi.fn(async () => Response.json({ ok: true, cancelled: false }))
  const hub = new UploadHub({
    local,
    userDataDir: dir,
    originOf: () => origin,
    http: () => ({ request }),
    remote: () => ({ id: 'desktop', contents }),
    window: () => window,
    log() {},
    show() {},
    onChange() {},
  })
  try {
    hub.start()
    const channels = uploadChannels(local)
    const event = { sender: contents, senderFrame: contents.mainFrame }
    expect(handlers.get(channels.state)?.(event)).toMatchObject({ canCancelBatchItem: true, canUploadSelections: true })
    const entries = [
      { name: 'a.wav', size: 3, lastModified: 1, type: 'audio/wav', folderPath: null, path: null, spool: null },
    ]
    const target = { kind: 'thread', projectId: null, threadKey: 't', title: null }
    expect(await handlers.get(channels.add)?.(event, entries, target)).toMatchObject({
      ok: false,
      error: expect.stringContaining('刷新'),
    })
    const act = handlers.get(channels.action) as (...args: unknown[]) => Promise<unknown>
    expect(() => act({ ...event, senderFrame: { origin } }, 'cancel', { item: 'u' })).toThrow()
    expect(warn).not.toHaveBeenCalled()
    expect(await act(event, 'cancel', { item: 'u' })).toBe('unsupported')
    expect(warn).toHaveBeenCalledWith(
      window,
      expect.objectContaining({ message: expect.stringContaining('仍可能上传') }),
    )
    expect(request).not.toHaveBeenCalled()
    expect(await act(event, 'cancel', { batchId: 'b', itemId: 'u' })).toBe('not-in-batch')
    expect(request).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith('/plugins/assets/api/upload-batches/b/items/u', {
      method: 'DELETE',
      signal: expect.any(AbortSignal),
    })
  } finally {
    hub.stop()
    handlers.clear()
    warn.mockClear()
    rmSync(dir, { recursive: true, force: true })
  }
})
