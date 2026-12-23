import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

const APP_DIRS = ['/usr/share/applications', '/usr/local/share/applications']

export interface DesktopApp {
  id: string
  file: string
  name: string
  names: string[]
}

export function readApp(file: string, text: string): DesktopApp | null {
  const values = new Map<string, string>()
  let inside = false
  for (const line of text.split('\n')) {
    if (line.startsWith('[')) inside = line.trim() === '[Desktop Entry]'
    const at = line.indexOf('=')
    if (inside && at > 0) values.set(line.slice(0, at).trim(), line.slice(at + 1).trim())
  }
  const yes = (key: string) => values.get(key) === 'true'
  const name = values.get('Name')
  if (values.get('Type') !== 'Application' || !name || !values.get('Exec')) return null
  if (yes('NoDisplay') || yes('Hidden') || yes('Terminal')) return null
  if ((values.get('Categories') ?? '').split(';').includes('TerminalEmulator')) return null
  const names = [...values].filter(([key]) => key === 'Name' || key.startsWith('Name[')).map(([, value]) => value)
  return { id: path.basename(file, '.desktop'), file, name, names: [...new Set(names)] }
}

export async function installedApps(dirs: readonly string[] = APP_DIRS) {
  const apps = new Map<string, DesktopApp>()
  for (const dir of dirs)
    for (const name of (await readdir(dir).catch(() => [])).sort()) {
      if (!name.endsWith('.desktop')) continue
      const file = path.join(dir, name)
      const app = readApp(file, await readFile(file, 'utf8').catch(() => ''))
      if (app) apps.set(app.id, app)
    }
  return [...apps.values()]
}

export function findApp(apps: readonly DesktopApp[], wanted: string) {
  const key = wanted
    .trim()
    .toLowerCase()
    .replace(/\.desktop$/, '')
  return (
    apps.find((app) => app.id.toLowerCase() === key) ??
    apps.find((app) => app.names.some((name) => name.toLowerCase() === key)) ??
    null
  )
}
