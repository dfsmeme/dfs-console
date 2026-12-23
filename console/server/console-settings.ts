import { existsSync, mkdirSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import { join } from 'node:path'
import type { SettingCheck } from '@dfs/contracts'
import { bothOf, copyOf, envLanguage, type Language, parseLanguage } from '@dfs/contracts'
import { CONSOLE_SETTINGS, type SettingNote } from '../shared/api.ts'
import { consoleSettingsCopy } from './copy/console-settings.ts'
import type { Database } from './db.ts'
import type { ConsoleListener } from './listener.ts'
import { absolutePath, dirProblem, NOT_ABSOLUTE } from './paths.ts'
import type { Settings } from './settings.ts'
import type { Tailnet } from './tailnet.ts'

export const GENERAL_SECTION = 'general'
export const LEGACY_PROJECTS_ROOT = 'console.projectsRoot'

export function defaultProjectsDir(home = homedir()) {
  return join(home, 'Documents', 'DFS Console')
}

export function previousDefaultProjectsDir(home = homedir()) {
  return join(home, 'Projects', 'dfs')
}

export function newProjectsDirProblem(dir: string, home = homedir()) {
  return dirProblem(dir, { writable: true, home })
}

export function checkNewProjectsDir(value: string, home = homedir()): SettingCheck {
  const dir = absolutePath(value, home)
  if (!dir) return { ok: false, error: NOT_ABSOLUTE() }
  const problem = newProjectsDirProblem(dir, home)
  return problem ? { ok: false, error: problem } : { ok: true, value: dir }
}

function unusableNote(problem: string | null): SettingNote | null {
  return problem ? { tone: 'warning', text: copyOf(consoleSettingsCopy).cantCreate(problem), link: null } : null
}

export interface ConsoleSettingsOptions {
  home?: string
  existingInstall?: boolean
  isolated?: boolean
  autoTitleModel?: () => string | null
}

export function defineConsoleSettings(
  settings: Settings,
  {
    home = homedir(),
    existingInstall = false,
    isolated = false,
    autoTitleModel = () => null,
  }: ConsoleSettingsOptions = {},
) {
  const parseDir = (raw: string) => absolutePath(raw, home) ?? raw
  settings.defineSection({ id: GENERAL_SECTION, title: bothOf(consoleSettingsCopy, 'general'), problem: null })
  settings.define(
    {
      key: CONSOLE_SETTINGS.newProjectsDir,
      section: GENERAL_SECTION,
      label: bothOf(consoleSettingsCopy, 'newProjectsDir'),
      input: { type: 'string', maxLength: 1024, placeholder: '~/Documents/DFS Console' },
      path: true,
      pick: 'projects',
      defaultValue: defaultProjectsDir(home),
      env: { name: 'DFS_CONSOLE_PROJECTS_DIR', parse: parseDir },
      check: (value) => checkNewProjectsDir(String(value), home),
      note: (value) => unusableNote(newProjectsDirProblem(String(value), home)),
    },
    {
      key: CONSOLE_SETTINGS.tailnet,
      section: GENERAL_SECTION,
      label: bothOf(consoleSettingsCopy, 'remoteAccess'),
      description: bothOf(consoleSettingsCopy, 'remoteAccessDescription'),
      input: { type: 'boolean' },
      defaultValue: true,
      env: { name: 'DFS_CONSOLE_TAILSCALE', parse: (raw) => raw !== 'off' },
    },
    {
      key: CONSOLE_SETTINGS.lanDirect,
      section: GENERAL_SECTION,
      label: bothOf(consoleSettingsCopy, 'lanDirect'),
      description: bothOf(consoleSettingsCopy, 'lanDirectDescription'),
      input: { type: 'boolean' },
      defaultValue: !isolated,
      env: isolated ? { name: 'DFS_CONSOLE_ISOLATED_HOST', parse: () => false } : undefined,
    },
    {
      key: CONSOLE_SETTINGS.language,
      section: GENERAL_SECTION,
      label: bothOf(consoleSettingsCopy, 'language'),
      input: {
        type: 'enum',
        options: [
          { value: 'zh', label: '\u4e2d\u6587' },
          { value: 'en', label: 'English' },
        ],
      },
      defaultValue: envLanguage(process.env),
    },
    {
      key: CONSOLE_SETTINGS.autoTitles,
      section: GENERAL_SECTION,
      label: bothOf(consoleSettingsCopy, 'autoTitles'),
      description: bothOf(consoleSettingsCopy, 'autoTitlesDescription'),
      input: { type: 'boolean' },
      defaultValue: true,
      note: (value) => {
        const model = value === true ? autoTitleModel() : null
        return model ? { tone: 'info', text: copyOf(consoleSettingsCopy).autoTitlesModel(model), link: null } : null
      },
    },
    {
      key: CONSOLE_SETTINGS.composerPredictions,
      section: GENERAL_SECTION,
      label: bothOf(consoleSettingsCopy, 'composerPredictions'),
      description: bothOf(consoleSettingsCopy, 'composerPredictionsDescription'),
      input: { type: 'boolean' },
      defaultValue: false,
    },
    {
      key: CONSOLE_SETTINGS.machineName,
      section: GENERAL_SECTION,
      label: bothOf(consoleSettingsCopy, 'machineName'),
      description: bothOf(consoleSettingsCopy, 'machineNameDescription'),
      input: { type: 'string', maxLength: 60, placeholder: hostname() },
      defaultValue: hostname(),
      env: { name: 'DFS_CONSOLE_MACHINE_NAME', parse: (raw) => raw.trim() || hostname() },
      check: (value) => {
        const name = String(value).trim()
        return name ? { ok: true, value: name } : { ok: false, error: copyOf(consoleSettingsCopy).machineNameEmpty }
      },
    },
  )
  settings.moveStored(LEGACY_PROJECTS_ROOT, CONSOLE_SETTINGS.newProjectsDir)
  if (existingInstall) settings.keepDefault(CONSOLE_SETTINGS.newProjectsDir, previousDefaultProjectsDir(home))
}

export const PROJECTS_DIR_DEFAULT_KEY = 'projectsDirDefault'

export function settleProjectsDirDefault(db: Database, hadDatabase: boolean) {
  const row = db.prepare('SELECT value FROM preferences WHERE key = ?').get(PROJECTS_DIR_DEFAULT_KEY)
  if (row !== undefined) return false
  db.prepare('INSERT INTO preferences (key, value) VALUES (?, ?)').run(
    PROJECTS_DIR_DEFAULT_KEY,
    hadDatabase ? 'previous' : 'documents',
  )
  return hadDatabase
}

export function prepareDefaultProjectsDir(settings: Settings, home = homedir()) {
  const info = settings.info(CONSOLE_SETTINGS.newProjectsDir)
  const dir = String(info.value)
  if (info.source !== 'default' || dir !== defaultProjectsDir(home) || existsSync(dir)) return null
  mkdirSync(dir, { recursive: true })
  return dir
}

export function wireConsoleSettings({ settings, tailnet }: { settings: Settings; tailnet: Tailnet }) {
  settings.onChange(CONSOLE_SETTINGS.tailnet, (value) => void tailnet.apply(value === true))
  tailnet.onChange(() => settings.refresh(CONSOLE_SETTINGS.tailnet))
}

export function consoleLanguage(settings: Pick<Settings, 'get'>): Language {
  return parseLanguage(settings.get(CONSOLE_SETTINGS.language)) ?? 'zh'
}

export function claimLanguage(settings: Settings, language: Language) {
  if (settings.info(CONSOLE_SETTINGS.language).source !== 'default') return settings.info(CONSOLE_SETTINGS.language)
  return settings.set(CONSOLE_SETTINGS.language, language)
}

export function startConsoleListener(settings: Settings, listener: ConsoleListener) {
  settings.onChange(CONSOLE_SETTINGS.lanDirect, (value) => void listener.apply(value === true))
  return listener.start(settings.get(CONSOLE_SETTINGS.lanDirect) === true)
}
