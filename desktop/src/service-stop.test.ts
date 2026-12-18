import { EventEmitter } from 'node:events'
import { ambientLanguage, setAmbientLanguage } from '@dfs/contracts'
import type { WebContents } from 'electron'
import { afterEach, describe, expect, it } from 'vitest'
import { disconnectText, SERVICE_STOPPED, watchServiceStop } from './service-stop.ts'

const local = 'http://127.0.0.1'
const originalLanguage = ambientLanguage()
afterEach(() => setAmbientLanguage(originalLanguage))

function mainWindow() {
  const mainFrame = { origin: local }
  const contents = Object.assign(new EventEmitter(), { mainFrame, ipc: new EventEmitter() })
  const take = watchServiceStop(contents as unknown as WebContents, () => local)
  const receive = (reasons: unknown, senderFrame = contents.mainFrame, sender = contents) =>
    contents.ipc.emit(SERVICE_STOPPED, { sender, senderFrame }, reasons)
  contents.emit('did-navigate')
  return { contents, receive, take }
}

describe('本机面板的停止回执', () => {
  it('只用一次，迟到的回执不带到重新接入后的下一次断开', () => {
    const { contents, receive, take } = mainWindow()
    receive([])
    expect(take()).toEqual([])
    receive(['upload'])
    expect(take()).toBeNull()
    contents.emit('did-navigate')
    expect(take()).toBeNull()
  })

  it('主窗口转到新页面后清除，子框架换页不影响本页', () => {
    const { contents, receive, take } = mainWindow()
    receive([])
    contents.emit('did-navigate-in-page', {}, '/settings/general', true)
    expect(take()).toBeNull()
    contents.emit('did-navigate')
    receive(['turn'])
    contents.emit('did-start-navigation', { isMainFrame: false })
    expect(take()).toEqual(['turn'])
    contents.emit('did-navigate')
    receive(['upload'])
    contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    receive([])
    expect(take()).toBeNull()
  })

  it('忽略别的窗口、子框架、旧框架、其他来源和无效的中断原因', () => {
    const { contents, receive, take } = mainWindow()
    receive([], contents.mainFrame, mainWindow().contents)
    receive([], { origin: local })
    receive({ stopped: false })
    receive(['unknown'])
    expect(take()).toBeNull()
    const previous = contents.mainFrame
    contents.mainFrame = { origin: local }
    contents.emit('did-navigate')
    receive([], previous)
    contents.mainFrame.origin = 'https://example.invalid'
    receive([])
    expect(take()).toBeNull()
  })
})

describe('桌面断开提示', () => {
  it('没有成功回执时只提示连接断开', () => {
    setAmbientLanguage('zh')
    expect(disconnectText(null)).toBe('本机工作台连接已断开。再次打开桌面程序可启动工作台。')
    setAmbientLanguage('en')
    expect(disconnectText(null)).toBe('The local console disconnected. Open the desktop app again to start it.')
  })

  it('按平台说明怎么重新打开，保留马上停打断的活', () => {
    setAmbientLanguage('zh')
    expect(disconnectText([], 'linux')).toMatch(/本机服务已停止\n再次打开桌面程序.*dfs-console start/)
    expect(disconnectText([], 'win32')).toContain('开始菜单')
    expect(disconnectText([], 'darwin')).toContain('双击')
    expect(disconnectText(['turn', 'upload'])).toContain('打断了：\n有对话在跑\n有上传在传')
    setAmbientLanguage('en')
    expect(disconnectText([], 'linux')).toMatch(
      /The local service has stopped\nOpen the desktop app.*dfs-console start/,
    )
    expect(disconnectText([], 'win32')).toContain('Start menu')
    expect(disconnectText([], 'darwin')).toContain('Double-click')
    expect(disconnectText(['turn', 'upload'])).toContain(
      'Interrupted:\nA conversation is running\nAn upload is in progress',
    )
  })
})
