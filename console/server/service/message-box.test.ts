import { describe, expect, it } from 'vitest'
import { MESSAGE_TEXT_ENV, MESSAGE_TITLE_ENV, messageBox, messageBoxScript } from './message-box.ts'

describe('Windows 提示框', () => {
  it('字经环境变量传给 PowerShell，不拼进脚本', async () => {
    const seen: { file: string; args: string[]; env: NodeJS.ProcessEnv }[] = []
    const text = '端口 9010 被占着"; Remove-Item C:\\ -Recurse #'
    await messageBox(text, {
      title: 'DFS Console',
      kind: 'error',
      env: { SystemRoot: 'C:\\Windows' },
      run: async (file, args, env) => {
        seen.push({ file, args, env })
        return ''
      },
    })
    const call = seen[0]
    expect(call?.file).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
    expect(call?.env[MESSAGE_TEXT_ENV]).toBe(text)
    expect(call?.env[MESSAGE_TITLE_ENV]).toBe('DFS Console')
    const encoded = call?.args.at(-1) ?? ''
    const script = Buffer.from(encoded, 'base64').toString('utf16le')
    expect(script).not.toContain('Remove-Item')
    expect(script).toContain("'OK','Error'")
    expect(messageBoxScript('info')).toContain("'OK','Information'")
  })
})

describe('mac 对话框', () => {
  it('经 osascript，字从参数传', async () => {
    const seen: { file: string; args: string[] }[] = []
    const text = '没起来"; do shell script "rm -rf ~'
    await messageBox(text, {
      title: 'DFS Console',
      kind: 'error',
      platform: 'darwin',
      ok: '好',
      run: async (file, args) => {
        seen.push({ file, args })
        return ''
      },
    })
    expect(seen[0]?.file).toBe('/usr/bin/osascript')
    const args = seen[0]?.args ?? []
    expect(args.slice(-3)).toEqual(['--', text, 'DFS Console'])
    const script = args.filter((_, i) => args[i - 1] === '-e').join('\n')
    expect(script).not.toContain('rm -rf')
    expect(script).toContain('buttons {"好"} default button "好" with icon stop')
  })
})
