import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { LANGUAGES, type Language } from './i18n.ts'

const SESSION_BEAT_MS = 30_000
const SESSION_LOST_MS = 100_000
const ON_DEMAND_FRESH_MS = 5 * 60_000

export function codexPluginDir(dataDir: string) {
  return join(dataDir, 'codex-plugin')
}

const sessionsDir = (dataDir: string) => join(codexPluginDir(dataDir), 'sessions')
const seenFile = (dataDir: string) => join(codexPluginDir(dataDir), 'seen.json')
const languageFile = (dataDir: string) => join(codexPluginDir(dataDir), 'language.json')
const backgroundFile = (dataDir: string) => join(codexPluginDir(dataDir), 'background.json')
const stoppedFile = (dataDir: string) => join(dataDir, 'run', 'stopped-by-user')
const onDemandFile = (dataDir: string) => join(dataDir, 'run', 'on-demand')

function readJson(file: string) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function write(file: string, text: string) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, text, { mode: 0o600 })
  renameSync(tmp, file)
}

function age(file: string) {
  try {
    return Date.now() - statSync(file).mtimeMs
  } catch {
    return null
  }
}

function alive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export function openCodexSession(dataDir: string, version: string | null) {
  const file = join(sessionsDir(dataDir), `${process.pid}.json`)
  const save = () => write(file, JSON.stringify({ version }))
  save()
  if (version) write(seenFile(dataDir), JSON.stringify({ version }))
  const beat = setInterval(() => {
    try {
      utimesSync(file, new Date(), new Date())
    } catch {
      try {
        save()
      } catch {}
    }
  }, SESSION_BEAT_MS)
  beat.unref()
  return () => {
    clearInterval(beat)
    rmSync(file, { force: true })
  }
}

export function codexSessions(dataDir: string): (string | null)[] {
  const dir = sessionsDir(dataDir)
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return []
  }
  return names.flatMap((name) => {
    const pid = Number(/^(\d+)\.json$/.exec(name)?.[1])
    if (!pid) return []
    const file = join(dir, name)
    if (!alive(pid)) {
      rmSync(file, { force: true })
      return []
    }
    if ((age(file) ?? Number.POSITIVE_INFINITY) > SESSION_LOST_MS) return []
    const version = readJson(file)?.version
    return [typeof version === 'string' ? version : null]
  })
}

export function lastCodexSession(dataDir: string): string | null {
  const version = readJson(seenFile(dataDir))?.version
  return typeof version === 'string' ? version : null
}

export function codexPluginLanguage(dataDir: string): Language | null {
  const language = readJson(languageFile(dataDir))?.language
  return LANGUAGES.includes(language) ? language : null
}

export function setCodexPluginLanguage(dataDir: string, language: Language) {
  write(languageFile(dataDir), JSON.stringify({ language }))
}

export function backgroundAllowed(dataDir: string) {
  return readJson(backgroundFile(dataDir))?.enabled !== false
}

export function setBackgroundAllowed(dataDir: string, enabled: boolean) {
  write(backgroundFile(dataDir), JSON.stringify({ enabled }))
}

export function stoppedByUser(dataDir: string) {
  return age(stoppedFile(dataDir)) !== null
}

export function markStoppedByUser(dataDir: string) {
  write(stoppedFile(dataDir), '')
}

export function requestOnDemand(dataDir: string) {
  write(onDemandFile(dataDir), '')
}

export function clearOnDemand(dataDir: string) {
  rmSync(onDemandFile(dataDir), { force: true })
}

export function takeOnDemand(dataDir: string) {
  const asked = age(onDemandFile(dataDir))
  clearOnDemand(dataDir)
  rmSync(stoppedFile(dataDir), { force: true })
  return asked !== null && asked < ON_DEMAND_FRESH_MS
}
