import {
  ambientLanguage,
  bothOf,
  copyOf,
  formatDateTime,
  type LocalizedText,
  listSeparator,
  localized,
} from '@dfs/contracts'
import type { Author, MaterialChanges, VersionAction, VersionChanges, VersionEntry } from './api.ts'
import { versionsCopy } from './copy/versions.ts'

export const AUTHOR_NAMES: Record<Author, LocalizedText> = {
  owner: bothOf(versionsCopy, 'owner'),
  assistant: bothOf(versionsCopy, 'assistant'),
  adopted: bothOf(versionsCopy, 'adopted'),
}

const ACTION_NAMES: Record<Exclude<VersionAction, 'restore' | 'edit' | 'revert'>, LocalizedText> = {
  start: bothOf(versionsCopy, 'start'),
  create: bothOf(versionsCopy, 'create'),
  import: bothOf(versionsCopy, 'import'),
  copy: bothOf(versionsCopy, 'copy'),
  package: bothOf(versionsCopy, 'package'),
  delete: bothOf(versionsCopy, 'delete'),
  adopt: bothOf(versionsCopy, 'adopt'),
  curate: bothOf(versionsCopy, 'curate'),
  recurate: bothOf(versionsCopy, 'recurate'),
}

function counts(parts: { added: number; removed: number; changed: number }) {
  const items = [
    parts.added ? copyOf(versionsCopy).addedCount(parts.added) : '',
    parts.removed ? copyOf(versionsCopy).removedCount(parts.removed) : '',
    parts.changed ? copyOf(versionsCopy).changedCount(parts.changed) : '',
  ]
  return items.filter(Boolean).join(listSeparator())
}

export function changeParts(changes: VersionChanges, sectionName: (id: string) => string = (id) => id) {
  const parts: string[] = []
  if (changes.name) parts.push(copyOf(versionsCopy).name)
  if (changes.brand !== undefined)
    parts.push(changes.brand ? copyOf(versionsCopy).markBrand : copyOf(versionsCopy).unmarkBrand)
  if (changes.cover)
    parts.push(
      {
        added: copyOf(versionsCopy).coverAdded,
        replaced: copyOf(versionsCopy).coverReplaced,
        removed: copyOf(versionsCopy).coverRemoved,
      }[changes.cover],
    )
  if (changes.sections?.length)
    parts.push(copyOf(versionsCopy).usage(changes.sections.map(sectionName).join(listSeparator())))
  if (changes.examples) {
    const { added, removed, edited } = changes.examples
    parts.push(
      copyOf(versionsCopy).examples(counts({ added: added.length, removed: removed.length, changed: edited.length })),
    )
  }
  if (changes.materials && counts(changes.materials))
    parts.push(copyOf(versionsCopy).materials(counts(changes.materials)))
  if (changes.originals) parts.push(copyOf(versionsCopy).originals(counts(changes.originals)))
  return parts
}

export function actionName(entry: Pick<VersionEntry, 'action' | 'source' | 'changes'>) {
  if (entry.action === 'restore') return copyOf(versionsCopy).restoredFrom(entry.source)
  if (entry.action === 'revert') return copyOf(versionsCopy).reverted(entry.changes.reverted ?? '')
  if (entry.action === 'edit') return null
  return localized(ACTION_NAMES[entry.action])
}

export function describeVersion(
  entry: Pick<VersionEntry, 'action' | 'source' | 'changes'>,
  sectionName?: (id: string) => string,
) {
  const action = actionName(entry)
  const parts = changeParts(entry.changes, sectionName)
  if (!action) return parts.join(copyOf(versionsCopy).partSep) || copyOf(versionsCopy).edited
  if (entry.action === 'revert') return action
  return parts.length && entry.action !== 'start'
    ? copyOf(versionsCopy).actionParts(action, parts.join(copyOf(versionsCopy).partSep))
    : action
}

export function clock(at: number, now = Date.now()) {
  const date = new Date(at)
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  if (new Date(now).toDateString() === date.toDateString()) return time
  const sameYear = new Date(now).getFullYear() === date.getFullYear()
  if (ambientLanguage() === 'en') {
    const day = formatDateTime(date, 'en', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })
    return `${day} ${time}`
  }
  const day = `${date.getMonth() + 1} \u6708 ${date.getDate()} \u65e5 ${time}`
  return sameYear ? day : `${date.getFullYear()} \u5e74 ${day}`
}

export function hasMaterialChanges(changes: MaterialChanges) {
  return changes.added.length + changes.removed.length + changes.changed.length > 0
}
