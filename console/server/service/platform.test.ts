import { describe, expect, it } from 'vitest'
import { browserCommand, isSupervised, systemLanguage } from './platform.ts'

describe('各平台的差别', () => {
  it('Windows 和 mac 用看护进程，Linux 用 systemd；打开浏览器各用系统自带的', () => {
    expect(isSupervised('win32')).toBe(true)
    expect(isSupervised('darwin')).toBe(true)
    expect(isSupervised('linux')).toBe(false)
    expect(browserCommand('http://127.0.0.1:9010/pair', 'darwin')).toEqual([
      '/usr/bin/open',
      'http://127.0.0.1:9010/pair',
    ])
    expect(browserCommand('u', 'linux')).toEqual(['xdg-open', 'u'])
    expect(browserCommand('u', 'win32', { SystemRoot: 'D:\\Win' })[0]).toBe('D:\\Win\\System32\\rundll32.exe')
  })

  it('没有 systemd 传语言时，按环境变量再按系统地区取', () => {
    expect(systemLanguage({}, 'zh-Hans-CN')).toBe('zh')
    expect(systemLanguage({ LANG: 'en_US.UTF-8' }, 'zh-CN')).toBe('en')
  })
})
