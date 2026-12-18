import { execFile } from 'node:child_process'
import { powerShellArgs, windowsPowerShell } from '@dfs/contracts/process'

export type MessageKind = 'error' | 'info' | 'question'

export const MESSAGE_TEXT_ENV = 'DFS_MESSAGE_TEXT'
export const MESSAGE_TITLE_ENV = 'DFS_MESSAGE_TITLE'

const ICONS: Record<MessageKind, string> = { error: 'Error', info: 'Information', question: 'Question' }

export function messageBoxScript(kind: MessageKind) {
  const buttons = kind === 'question' ? 'YesNo' : 'OK'
  return [
    'Add-Type -AssemblyName System.Windows.Forms',
    `$r=[System.Windows.Forms.MessageBox]::Show($env:${MESSAGE_TEXT_ENV},$env:${MESSAGE_TITLE_ENV},'${buttons}','${ICONS[kind]}')`,
    'Write-Output $r',
  ].join(';')
}

export type MessageRun = (file: string, args: string[], env: NodeJS.ProcessEnv) => Promise<string>

const runPowerShell: MessageRun = (file, args, env) =>
  new Promise((done) => {
    execFile(file, args, { env, windowsHide: true, timeout: 0 }, (_error, stdout) => done(String(stdout ?? '')))
  })

export function dialogScript(kind: MessageKind, labels: { ok: string; yes: string; no: string }) {
  const quote = (value: string) => `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
  const buttons =
    kind === 'question'
      ? `buttons {${quote(labels.no)}, ${quote(labels.yes)}} default button ${quote(labels.yes)} cancel button ${quote(labels.no)}`
      : `buttons {${quote(labels.ok)}} default button ${quote(labels.ok)}`
  const icon = kind === 'error' ? ' with icon stop' : kind === 'question' ? ' with icon caution' : ''
  return [
    'on run argv',
    'try',
    `set answer to display dialog (item 1 of argv) with title (item 2 of argv) ${buttons}${icon}`,
    'return button returned of answer',
    'on error',
    'return ""',
    'end try',
    'end run',
  ]
}

export function osascriptArgs(
  text: string,
  title: string,
  kind: MessageKind,
  labels: { ok: string; yes: string; no: string },
) {
  return [...dialogScript(kind, labels).flatMap((line) => ['-e', line]), '--', text, title]
}

export async function messageBox(
  text: string,
  options: {
    title: string
    kind: MessageKind
    run?: MessageRun
    env?: NodeJS.ProcessEnv
    platform?: string
    labels?: { ok: string; yes: string; no: string }
  },
) {
  if ((options.platform ?? process.platform) === 'darwin') {
    const labels = options.labels ?? { ok: 'OK', yes: 'Yes', no: 'No' }
    const out = await (options.run ?? runPowerShell)(
      '/usr/bin/osascript',
      osascriptArgs(text, options.title, options.kind, labels),
      options.env ?? process.env,
    )
    return out.trim() === labels.yes
  }
  const env = { ...(options.env ?? process.env), [MESSAGE_TEXT_ENV]: text, [MESSAGE_TITLE_ENV]: options.title }
  const out = await (options.run ?? runPowerShell)(
    windowsPowerShell(env),
    powerShellArgs(messageBoxScript(options.kind)),
    env,
  )
  return out.trim() === 'Yes'
}
