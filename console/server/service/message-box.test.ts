import { describe, expect, it } from 'vitest'
import { MESSAGE_TEXT_ENV, MESSAGE_TITLE_ENV, messageBox, messageBoxScript } from './message-box.ts'

describe('Windows 提示框', () => {
  it('字经环境变量传给 PowerShell，不拼进脚本；问句是"是/否"', async () => {
    const seen: { file: string; args: string[]; env: NodeJS.ProcessEnv }[] = []
    const text = '端口 9010 被占着"; Remove-Item C:\\ -Recurse #'
    const yes = await messageBox(text, {
      title: 'DFS Console',
      kind: 'question',
      env: { SystemRoot: 'C:\\Windows' },
      run: async (file, args, env) => {
        seen.push({ file, args, env })
        return 'Yes\r\n'
      },
    })
    expect(yes).toBe(true)
    const call = seen[0]
    expect(call?.file).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
    expect(call?.env[MESSAGE_TEXT_ENV]).toBe(text)
    expect(call?.env[MESSAGE_TITLE_ENV]).toBe('DFS Console')
    const encoded = call?.args.at(-1) ?? ''
    const script = Buffer.from(encoded, 'base64').toString('utf16le')
    expect(script).not.toContain('Remove-Item')
    expect(script).toContain("'YesNo','Question'")
    expect(messageBoxScript('error')).toContain("'OK','Error'")
  })
})

describe('mac 对话框', () => {
  it('经 osascript，字从参数传，问句是"不换/换"', async () => {
    const seen: { file: string; args: string[] }[] = []
    const text = '没起来"; do shell script "rm -rf ~'
    const yes = await messageBox(text, {
      title: 'DFS Console',
      kind: 'question',
      platform: 'darwin',
      labels: { ok: '好', yes: '换', no: '不换' },
      run: async (file, args) => {
        seen.push({ file, args })
        return '换\n'
      },
    })
    expect(yes).toBe(true)
    expect(seen[0]?.file).toBe('/usr/bin/osascript')
    const args = seen[0]?.args ?? []
    expect(args.slice(-3)).toEqual(['--', text, 'DFS Console'])
    const script = args.filter((_, i) => args[i - 1] === '-e').join('\n')
    expect(script).not.toContain('rm -rf')
    expect(script).toContain('buttons {"不换", "换"}')
  })
})
