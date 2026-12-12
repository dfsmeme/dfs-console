import { copyOf } from '@dfs/contracts'
import { contextMenuCopy } from '../copy/lib/context-menu'

export interface MenuEntry<A extends string> {
  action: A
  label: string
  disabled: string | null
}

export type MenuGroups<A extends string> = MenuEntry<A>[][]

export function menuEntry<A extends string>(action: A, label: string, disabled: string | null = null): MenuEntry<A> {
  return { action, label, disabled }
}

export const COPIED_PREVIEW = 120

function preview(text: string) {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > COPIED_PREVIEW ? `${flat.slice(0, COPIED_PREVIEW)}…` : flat
}

export function copiedToast(copied: boolean, what: string, text: string) {
  return copied
    ? { title: copyOf(contextMenuCopy).copied(what), description: preview(text), type: 'success' as const }
    : { title: copyOf(contextMenuCopy).copyFailed, description: text, type: 'error' as const }
}
