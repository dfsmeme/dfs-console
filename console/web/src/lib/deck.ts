import { useSyncExternalStore } from 'react'
import { reviewScope } from './review-store'

export const DECK_LIMIT = 5

export interface DeckSlot {
  key: string
  projectId: string
  threadId: string | null
  order: number
  openedAt: number
}

export interface DeckTarget {
  projectId: string
  threadId: string | null
}

export interface Deck {
  slots: DeckSlot[]
  next: number
}

export const EMPTY_DECK: Deck = { slots: [], next: 0 }

export function slotMatches(slot: DeckSlot, target: DeckTarget) {
  return target.threadId === null
    ? slot.threadId === null && slot.projectId === target.projectId
    : slot.threadId === target.threadId
}

export function visitDeck(
  deck: Deck,
  target: DeckTarget,
  makeKey: (target: DeckTarget) => string,
  limit = DECK_LIMIT,
  now = Date.now(),
): Deck {
  const found = deck.slots.find((slot) => slotMatches(slot, target))
  if (found && deck.slots[0] === found) return deck
  const slot: DeckSlot = found ?? {
    key: makeKey(target),
    projectId: target.projectId,
    threadId: target.threadId,
    order: deck.next,
    openedAt: now,
  }
  const rest = deck.slots.filter((candidate) => candidate !== found && candidate.key !== slot.key)
  return { slots: [slot, ...rest].slice(0, limit), next: found ? deck.next : deck.next + 1 }
}

export function settleDeck(deck: Deck, key: string, threadId: string): Deck {
  if (!deck.slots.some((slot) => slot.key === key && slot.threadId === null)) return deck
  return {
    ...deck,
    slots: deck.slots.map((slot) => (slot.key === key ? { ...slot, threadId } : slot)),
  }
}

export function dropDeckSlots(deck: Deck, drop: (slot: DeckSlot) => boolean): Deck {
  const slots = deck.slots.filter((slot) => !drop(slot))
  return slots.length === deck.slots.length ? deck : { ...deck, slots }
}

export function renewDraftSlot(deck: Deck, key: string, makeKey: () => string, now = Date.now()): Deck {
  const old = deck.slots.find((slot) => slot.key === key && slot.threadId === null)
  if (!old) return deck
  const fresh: DeckSlot = { ...old, key: makeKey(), order: deck.next, openedAt: now }
  return {
    slots: [fresh, ...deck.slots.filter((slot) => slot !== old)],
    next: deck.next + 1,
  }
}

export interface KeptDraft {
  key: string
  projectId: string
  openedAt: number
}

export function keptDrafts(deck: Deck): KeptDraft[] {
  return deck.slots
    .filter((slot) => slot.threadId === null)
    .sort((a, b) => b.openedAt - a.openedAt || b.order - a.order)
    .map((slot) => ({ key: slot.key, projectId: slot.projectId, openedAt: slot.openedAt }))
}

export function mountOrder(deck: Deck) {
  return [...deck.slots].sort((a, b) => a.order - b.order)
}

export interface ProjectGroup {
  projectId: string
  slots: DeckSlot[]
  recent: string
}

export function projectGroups(deck: Deck): ProjectGroup[] {
  const groups = new Map<string, ProjectGroup>()
  for (const slot of mountOrder(deck)) {
    const group = groups.get(slot.projectId)
    if (group) group.slots.push(slot)
    else groups.set(slot.projectId, { projectId: slot.projectId, slots: [slot], recent: slot.key })
  }
  for (const slot of [...deck.slots].reverse()) {
    const group = groups.get(slot.projectId)
    if (group) group.recent = slot.key
  }
  return [...groups.values()]
}

export function newOwnerKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  return `new-${[...bytes].map((byte) => byte.toString(36).padStart(2, '0')).join('')}`
}

export function draftOwner(projectId: string) {
  const scope = reviewScope(projectId, null)
  const key = `${scope.key}:owner`
  const fresh = newOwnerKey()
  try {
    const saved = localStorage.getItem(key)
    scope.markOpened()
    if (saved && /^new-[a-z0-9]{16}$/.test(saved)) return saved
    localStorage.setItem(key, fresh)
  } catch {}
  return fresh
}

let deck = EMPTY_DECK
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function currentDeck() {
  return deck
}

export function visitConversation(target: DeckTarget, makeKey: (target: DeckTarget) => string) {
  const next = visitDeck(deck, target, makeKey)
  if (next === deck) return next.slots[0] ?? null
  deck = next
  emit()
  return deck.slots[0] ?? null
}

export function settleConversation(key: string, threadId: string) {
  const next = settleDeck(deck, key, threadId)
  if (next === deck) return
  deck = next
  emit()
}

function replaceDeck(next: Deck) {
  if (next === deck) return
  deck = next
  emit()
}

export function dropConversation(key: string) {
  replaceDeck(dropDeckSlots(deck, (slot) => slot.key === key))
}

export function dropThreads(gone: ReadonlySet<string>) {
  replaceDeck(dropDeckSlots(deck, (slot) => slot.threadId !== null && gone.has(slot.threadId)))
}

export function dropProjects(projects: ReadonlySet<string>) {
  replaceDeck(dropDeckSlots(deck, (slot) => projects.has(slot.projectId)))
}

export function renewDraft(key: string) {
  const slot = deck.slots.find((s) => s.key === key)
  if (slot) replaceDeck(renewDraftSlot(deck, key, () => draftOwner(slot.projectId)))
}

export function useDeck() {
  return useSyncExternalStore(subscribe, () => deck)
}
