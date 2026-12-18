import { ASSET_KIND_LABELS, copyOf, mediaClock } from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import type { AssetDetail } from '../shared/api.ts'
import { formatBytes } from '../shared/bytes.ts'
import { transcribeText } from './agent-text/transcribe.ts'
import { toolTitlesCopy } from './copy/tool-titles.ts'
import type { Transcript } from './transcribe.ts'
import { DOWNLOAD_BYTES, MODEL_NAME, modelSource } from './transcribe-model.ts'
import type { TranscriptSentence } from './transcript.ts'

const say = () => agentCopy(transcribeText)

export const TRANSCRIBE_ASSET = 'transcribe_asset'
export const TRANSCRIBE_WAIT_LIMIT_SECONDS = 50
export const TRANSCRIBE_WAIT_DEFAULT_SECONDS = 45
export const TRANSCRIPT_PAGE_BYTES = 8000

export type TranscribeView =
  | { state: 'done'; transcript: Transcript; cached: boolean }
  | { state: 'model'; received: number; total: number }
  | { state: 'waiting' }
  | { state: 'loading' | 'running'; heard: number; duration: number | null; elapsedSeconds: number }
  | { state: 'failed'; error: string }

export interface TranscribeTools {
  detail(id: string): Promise<AssetDetail | null>
  unreadable?(id: string): Promise<string | null>
  transcribe(id: string, waitMs: number): Promise<TranscribeView | null>
}

export function transcribeTool(): Tool {
  return {
    name: TRANSCRIBE_ASSET,
    title: copyOf(toolTitlesCopy).transcribe,
    description: [say().k30, say().k29, say().k28(formatBytes(DOWNLOAD_BYTES))].join(''),
    inputSchema: {
      type: 'object',
      properties: {
        asset_id: { type: 'string', description: say().k27 },
        words: { type: 'boolean', description: say().k26 },
        from: { type: 'integer', minimum: 1, description: say().k25 },
        wait_seconds: {
          type: 'number',
          minimum: 0,
          maximum: TRANSCRIBE_WAIT_LIMIT_SECONDS,
          description: say().k24(TRANSCRIBE_WAIT_DEFAULT_SECONDS, TRANSCRIBE_WAIT_LIMIT_SECONDS),
        },
      },
      required: ['asset_id'],
      additionalProperties: false,
    },
    annotations: {
      title: copyOf(toolTitlesCopy).transcribe,
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  }
}

function errorResult(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

function textResult(text: string): CallToolResult {
  return { content: [{ type: 'text', text }] }
}

function secondsText(value: number) {
  return value.toFixed(2)
}

export function sentenceLines(sentence: TranscriptSentence, order: number, words: boolean) {
  const line = `${order} | ${secondsText(sentence.start)} | ${secondsText(sentence.end)} | ${sentence.text.replace(/\s+/g, ' ')}`
  if (!words) return line
  const starts = sentence.words.map((word) => `${word.text}@${secondsText(word.start)}`).join(' ')
  return say().k34(line, starts || say().k23)
}

export function transcriptPage(sentences: readonly TranscriptSentence[], from: number, words: boolean) {
  const lines: string[] = []
  let bytes = 0
  for (let at = from - 1; at < sentences.length; at++) {
    const text = sentenceLines(sentences[at] as TranscriptSentence, at + 1, words)
    bytes += Buffer.byteLength(text) + 1
    if (lines.length > 0 && bytes > TRANSCRIPT_PAGE_BYTES) break
    lines.push(text)
  }
  return lines
}

function progressText(view: Exclude<TranscribeView, { state: 'done' } | { state: 'failed' }>, detail: AssetDetail) {
  const again = say().k22(TRANSCRIBE_ASSET)
  if (view.state === 'model') {
    const done = view.total > 0 && view.received >= view.total
    const step = done ? say().k21 : say().k20(formatBytes(view.received), formatBytes(view.total))
    return say().k19(MODEL_NAME, step, detail.name, again)
  }
  if (view.state === 'waiting') return say().k18(detail.name, again)
  if (view.state === 'loading') return say().k17(detail.name, view.elapsedSeconds, again)
  const total = view.duration === null ? '' : ` / ${mediaClock(view.duration)}`
  return say().k16(detail.name, mediaClock(view.heard), total, view.elapsedSeconds, again)
}

function doneText(detail: AssetDetail, transcript: Transcript, cached: boolean, from: number, words: boolean) {
  const { sentences } = transcript
  const head = [
    say().k33(
      detail.name,
      detail.id,
      mediaClock(transcript.duration),
      modelSource(),
      cached ? say().k15 : say().k14(Math.max(1, Math.round(transcript.elapsedMs / 1000))),
    ),
    say().k13,
  ]
  if (sentences.length === 0) return [...head, say().k12].join('\n')
  if (from > sentences.length) return [...head, say().k11(sentences.length)].join('\n')
  const page = transcriptPage(sentences, from, words)
  const last = from + page.length - 1
  const more = last < sentences.length
  return [
    ...head,
    say().k32(sentences.length, from, last, more ? say().k10(last + 1) : say().k9),
    say().k31(words ? say().k8 : ''),
    say().k7,
    ...page,
  ].join('\n')
}

export async function callTranscribe(tools: TranscribeTools, fields: Record<string, unknown>): Promise<CallToolResult> {
  if (typeof fields.asset_id !== 'string' || !fields.asset_id.trim()) return errorResult(say().k6)
  if (fields.words !== undefined && typeof fields.words !== 'boolean') return errorResult(say().k5)
  if (fields.from !== undefined && !(Number.isInteger(fields.from) && (fields.from as number) >= 1))
    return errorResult(say().k4)
  const wait = fields.wait_seconds
  if (wait !== undefined && (typeof wait !== 'number' || !Number.isFinite(wait) || wait < 0))
    return errorResult(say().k3)
  const id = fields.asset_id.trim()
  const detail = await tools.detail(id)
  if (!detail) return errorResult(say().k2(id))
  const hasSound = detail.media === 'audio' || (detail.media === 'video' && detail.info.audioCodec !== null)
  if (!hasSound) return errorResult(say().k1(detail.name, copyOf(ASSET_KIND_LABELS)[detail.kind]))
  const seconds = Math.min(
    TRANSCRIBE_WAIT_LIMIT_SECONDS,
    typeof wait === 'number' ? wait : TRANSCRIBE_WAIT_DEFAULT_SECONDS,
  )
  const view = await tools.transcribe(id, seconds * 1000)
  if (!view) return errorResult(say().k0(id))
  if (view.state === 'failed') {
    const unreadable = await tools.unreadable?.(id)
    return errorResult(unreadable ? say().k44(detail.name, unreadable) : say().k45(view.error))
  }
  if (view.state !== 'done') return textResult(progressText(view, detail))
  return textResult(
    doneText(detail, view.transcript, view.cached, (fields.from as number | undefined) ?? 1, fields.words === true),
  )
}
