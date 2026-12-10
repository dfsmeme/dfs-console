import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Language, languageOf, parseLanguage } from '@dfs/contracts'

export const LANGUAGE_FILE = 'language.json'

export function readLanguage(userDataDir: string, systemLocales: readonly string[]): Language {
  try {
    const value = JSON.parse(readFileSync(join(userDataDir, LANGUAGE_FILE), 'utf8')) as { language?: unknown }
    const saved = parseLanguage(value.language)
    if (saved) return saved
  } catch {}
  return languageOf(systemLocales)
}

export function writeLanguage(userDataDir: string, language: Language) {
  mkdirSync(userDataDir, { recursive: true })
  const file = join(userDataDir, LANGUAGE_FILE)
  writeFileSync(`${file}.tmp`, `${JSON.stringify({ language }, null, 2)}\n`)
  renameSync(`${file}.tmp`, file)
}
