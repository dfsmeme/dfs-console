import { execFile } from 'node:child_process'
import { powerShellArgs, windowsPowerShell } from '@dfs/contracts/process'

export type MessageKind = 'error' | 'info'

export const MESSAGE_TEXT_ENV = 'DFS_MESSAGE_TEXT'
export const MESSAGE_TITLE_ENV = 'DFS_MESSAGE_TITLE'

const ICONS: Record<MessageKind, string> = { error: 'Error', info: 'Information' }

export function messageBoxScript(kind: MessageKind) {
  return [
    'Add-Type -AssemblyName System.Windows.Forms',
    `[void][System.Windows.Forms.MessageBox]::Show($env:${MESSAGE_TEXT_ENV},$env:${MESSAGE_TITLE_ENV},'OK','${ICONS[kind]}')`,
  ].join(';')
}

export type MessageRun = (file: string, args: string[], env: NodeJS.ProcessEnv) => Promise<string>

const runPowerShell: MessageRun = (file, args, env) =>
  new Promise((done) => {
    execFile(file, args, { env, windowsHide: true, timeout: 0 }, (_error, stdout) => done(String(stdout ?? '')))
  })

export function dialogScript(kind: MessageKind, ok: string) {
  const quote = (value: string) => `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
  const icon = kind === 'error' ? ' with icon stop' : ''
  return [
    'on run argv',
    'try',
    `display dialog (item 1 of argv) with title (item 2 of argv) buttons {${quote(ok)}} default button ${quote(ok)}${icon}`,
    'end try',
    'end run',
  ]
}

export function osascriptArgs(text: string, title: string, kind: MessageKind, ok: string) {
  return [...dialogScript(kind, ok).flatMap((line) => ['-e', line]), '--', text, title]
}

export async function messageBox(
  text: string,
  options: {
    title: string
    kind: MessageKind
    run?: MessageRun
    env?: NodeJS.ProcessEnv
    platform?: string
    ok?: string
  },
) {
  if ((options.platform ?? process.platform) === 'darwin') {
    await (options.run ?? runPowerShell)(
      '/usr/bin/osascript',
      osascriptArgs(text, options.title, options.kind, options.ok ?? 'OK'),
      options.env ?? process.env,
    )
    return
  }
  const env = { ...(options.env ?? process.env), [MESSAGE_TEXT_ENV]: text, [MESSAGE_TITLE_ENV]: options.title }
  await (options.run ?? runPowerShell)(windowsPowerShell(env), powerShellArgs(messageBoxScript(options.kind)), env)
}
