import { MIGRATION_COPY } from './copy.ts'
import { ambientLanguage } from './i18n.ts'

export interface MigrationProgress {
  phase: 'backup' | 'migrate' | 'verify' | 'start' | 'failed'
  database: 'console' | 'assets' | 'styles' | 'effects' | 'storyboard' | 'shotlist' | 'topics' | 'other'
  done: number
  total: number
}
export const MIGRATION_PATH = '/api/migration-progress'
export function progressText(value: MigrationProgress, language = ambientLanguage()) {
  const copy = MIGRATION_COPY[language]
  return {
    title: copy[value.phase],
    detail: [copy[value.database], value.total ? copy.steps(value.done, value.total) : ''].filter(Boolean).join(' · '),
    retry: value.phase === 'failed' ? copy.retry : '',
  }
}
