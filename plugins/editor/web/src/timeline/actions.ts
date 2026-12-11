import { comma, copyOf } from '@dfs/contracts'
import { actionsAgentText } from '../agent-text/timeline/actions'
import { actionsCopy } from '../copy/timeline/actions'
import { panelsText } from './panels'
import { locationText, type ReferenceContext } from './references'

function secondsText(seconds: number) {
  return seconds.toFixed(2).replace(/\.?0+$/, '') || '0'
}

export function loopsText(loops: number) {
  const rounded = Math.round(loops * 100) / 100
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2)
}

function at(frame: number, fps: number) {
  return (frame / fps).toFixed(2)
}

function subject(context: ReferenceContext) {
  if (context.sound) return copyOf(actionsAgentText).soundInVideo
  return context.kind === 'video' ? copyOf(actionsAgentText).video : copyOf(actionsAgentText).audio
}

export function describeReference(context: ReferenceContext) {
  const { fps, from, to } = context
  const lines = [
    copyOf(actionsAgentText).intro(subject(context)),
    copyOf(actionsAgentText).fileIn(context.filesIn, context.path),
  ]
  if (context.asset) {
    const where = context.asset.manifest
      ? copyOf(actionsAgentText).inManifest(context.asset.manifest)
      : copyOf(actionsAgentText).inManifestAny
    lines.push(
      copyOf(actionsAgentText).assetLine(
        context.asset.name ?? context.asset.id,
        context.asset.id,
        where,
        context.asset.path,
      ),
    )
  }
  if (context.at) {
    const outer = context.outerAt ? copyOf(actionsAgentText).outer(locationText(context.outerAt)) : ''
    lines.push(copyOf(actionsAgentText).codeAt(locationText(context.at), outer))
  } else {
    lines.push(copyOf(actionsAgentText).codeUnknown)
  }
  if (context.occurrence) {
    lines.push(copyOf(actionsAgentText).occurrence(context.occurrence.total, context.occurrence.index))
  }
  lines.push(
    copyOf(actionsAgentText).inVideo(
      at(from, fps),
      at(to, fps),
      from,
      Math.max(from, to - 1),
      secondsText((to - from) / fps),
    ),
  )
  const panels = panelsText(context.panels)
  if (panels) lines.push(copyOf(actionsAgentText).panels(panels))
  if (context.fileFrom !== null && context.fileTo !== null) {
    const loops = context.loops ? copyOf(actionsAgentText).loops(loopsText(context.loops)) : ''
    const hold = context.fileHold > 0 ? copyOf(actionsAgentText).hold(context.fileHold.toFixed(2)) : ''
    lines.push(copyOf(actionsAgentText).fileRange(context.fileFrom.toFixed(2), context.fileTo.toFixed(2), hold, loops))
  }
  return lines
}

function onlyThis(context: ReferenceContext) {
  const notes: string[] = []
  if (context.occurrence) notes.push(copyOf(actionsAgentText).otherOccurrences(context.occurrence.total - 1))
  if (context.others > 0) notes.push(copyOf(actionsAgentText).otherRefs(context.others))
  return notes.length ? copyOf(actionsAgentText).onlyHereNotes(notes.join(comma())) : copyOf(actionsAgentText).onlyHere
}

export function clipPhrases(): readonly string[] {
  return copyOf(actionsCopy).phrases
}

const BREAK_BEFORE = /[\s\uff0c\u3002\u3001\uff1b\uff1a,.;:\uff01\uff1f!?\uff08(]$/

export function insertPhrase(text: string, start: number, end: number, phrase: string) {
  const copy = copyOf(actionsCopy)
  const words = phrase === copy.replacePhrase ? copy.replaceWords : phrase
  const before = text.slice(0, start)
  const joined = before === '' || BREAK_BEFORE.test(before) ? words : `${comma()}${words}`
  return { text: `${before}${joined}${text.slice(end)}`, caret: start + joined.length }
}

function fileName(path: string) {
  return path.slice(path.lastIndexOf('/') + 1) || path
}

function kindName(context: ReferenceContext) {
  if (context.sound) return copyOf(actionsCopy).videoSound
  return context.kind === 'video' ? copyOf(actionsCopy).video : copyOf(actionsCopy).audio
}

export function clipTitle(context: ReferenceContext) {
  const { fps, from, to } = context
  return copyOf(actionsCopy).title(kindName(context), fileName(context.path), at(from, fps), at(to, fps))
}

export function clipLines(context: ReferenceContext) {
  return [...describeReference(context), copyOf(actionsAgentText).assetHint, `- ${onlyThis(context)}`]
}

export function clipHandoff(context: ReferenceContext, request: string) {
  const lines = [copyOf(actionsAgentText).handoffIntro, ...clipLines(context)]
  return { title: clipTitle(context), text: lines.join('\n'), draft: request.trim() }
}
