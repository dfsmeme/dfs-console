import { copyOf, MODEL_CONTEXT_SENT, MODEL_CONTEXT_TEXT_LIMIT, projectFileHandoffId } from '@dfs/contracts'
import { formatBytes } from '@dfs/ui/lib/byte-size'
import type { FileCardInfo, RefsResponse } from '../../../../shared/project-files'
import { fileChatCopy } from '../../copy/lib/project-files/chat'
import { formatDate } from '../format'
import { composeInView, registerViewPoster, setViewContext, type ViewCompose } from '../view-bridge'
import { fileCards } from './api'

export const FILES_CONTEXT_SOURCE = 'console.files'
const REF_LINES_SHOWN = 30

function baseName(path: string) {
  return path.slice(path.lastIndexOf('/') + 1)
}

export function fileCardCompose(card: FileCardInfo): ViewCompose {
  const tx = copyOf(fileChatCopy)
  const lines = [tx.cardIntro, tx.path(card.path)]
  if (card.kind === 'dir') lines.push(tx.folder)
  else {
    lines.push(tx.kind(tx.kinds[card.type ?? 'other']))
    lines.push(tx.size(formatBytes(card.size)))
  }
  lines.push(tx.modified(formatDate(card.mtimeMs)))
  if (card.assetId) lines.push(tx.asset(card.assetId))
  return { title: tx.cardTitle(card.name), text: lines.join('\n'), handoff: projectFileHandoffId(card.path) }
}

export async function referFiles(owner: string, projectId: string, paths: readonly string[]) {
  const { cards } = await fileCards(projectId, paths)
  for (const card of cards) await composeInView(owner, fileCardCompose(card))
  return cards.length
}

export function renameHandoff(from: string, to: string, refs: RefsResponse): ViewCompose {
  const tx = copyOf(fileChatCopy)
  const lines = [tx.renameAsk(from, to)]
  if (refs.refs.length) {
    lines.push('', tx.renameRefs)
    for (const ref of refs.refs.slice(0, REF_LINES_SHOWN)) lines.push(`- ${ref.file}:${ref.line}  ${ref.text}`)
    if (refs.refs.length > REF_LINES_SHOWN) lines.push('- …')
  }
  if (!refs.complete) lines.push('', tx.renameRefsPartial)
  if (refs.turns.length) lines.push('', tx.renameTurns(refs.turns.map((turn) => turn.title).join(tx.listSep)))
  return { title: tx.renameTitle(baseName(from)), text: lines.join('\n'), handoff: `rename-${from}`.slice(0, 100) }
}

const notes = new Map<string, string[]>()
const listening = new Set<string>()

function pushNotes(owner: string) {
  const tx = copyOf(fileChatCopy)
  const lines = notes.get(owner) ?? []
  const text = lines.length
    ? `${tx.noteTag} ${tx.noteIntro}\n${lines.join('\n')}`.slice(0, MODEL_CONTEXT_TEXT_LIMIT)
    : ''
  setViewContext(owner, FILES_CONTEXT_SOURCE, {
    content: text ? [{ type: 'text', text }] : [],
    ...(text ? { summary: tx.noteSummary } : {}),
  })
}

export function noteFilesChange(owner: string, line: string) {
  if (!listening.has(owner)) {
    listening.add(owner)
    registerViewPoster(owner, FILES_CONTEXT_SOURCE, (message) => {
      if (message.method === MODEL_CONTEXT_SENT) notes.delete(owner)
    })
  }
  notes.set(owner, [...(notes.get(owner) ?? []), line])
  pushNotes(owner)
}

export function fileChangeLines() {
  const tx = copyOf(fileChatCopy)
  const list = (paths: readonly string[]) => paths.join(', ')
  return {
    renamed: tx.renamed,
    deleted: (paths: readonly string[]) => tx.deleted(list(paths)),
    deletedForever: (paths: readonly string[]) => tx.deletedForever(list(paths)),
    restored: (paths: readonly string[]) => tx.restored(list(paths)),
  }
}
