import {
  copyOf,
  HOST_GENERATE_PATH,
  HOST_GENERATE_TIMEOUT_MS,
  HostGenerated,
  PLUGIN_TOKEN_HEADER,
} from '@dfs/contracts'
import type { HostClientOptions } from '@dfs/plugin-server/host-client'
import { z } from 'zod'
import type { Lead } from '../shared/api.ts'
import { screenText } from './agent-text/screen.ts'
import { collectCopy } from './copy/collect.ts'
import type { Screened } from './leads.ts'

export const SCREEN_SCHEMA = {
  type: 'object',
  properties: {
    results: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          recommend: { type: 'boolean' },
          reason: { type: 'string' },
          angle: { type: 'string' },
          sameAs: { type: ['string', 'null'] },
        },
        required: ['id', 'recommend', 'reason', 'angle', 'sameAs'],
        additionalProperties: false,
      },
    },
  },
  required: ['results'],
  additionalProperties: false,
}

const Results = z.object({
  results: z.array(
    z.object({
      id: z.string(),
      recommend: z.boolean(),
      reason: z.string().trim().max(1000),
      angle: z.string().trim().max(1000),
      sameAs: z.string().nullable(),
    }),
  ),
})

export function screenPrompt(leads: readonly Lead[], known: readonly Lead[]) {
  const text = copyOf(screenText)
  const line = (lead: Lead) =>
    JSON.stringify({
      id: lead.id,
      title: lead.title,
      summary: lead.summary,
      source: lead.sources.map((source) => source.name).join(', '),
    })
  return [
    text.task,
    text.pick,
    text.reason,
    text.angle,
    text.same,
    text.all,
    ...(known.length ? ['', text.known, ...known.map(({ id, title }) => JSON.stringify({ id, title }))] : []),
    '',
    text.leads,
    ...leads.map(line),
  ].join('\n')
}

export function readScreened(value: unknown, leads: readonly Lead[], known: readonly Lead[]): Screened[] | null {
  const parsed = Results.safeParse(value)
  if (!parsed.success) return null
  const waiting = new Set(leads.map((lead) => lead.id))
  const targets = new Set([...waiting, ...known.map((lead) => lead.id)])
  const merged = new Set<string>()
  const results: Screened[] = []
  for (const result of parsed.data.results) {
    if (!waiting.delete(result.id)) continue
    const sameAs =
      result.sameAs && result.sameAs !== result.id && targets.has(result.sameAs) && !merged.has(result.sameAs)
        ? result.sameAs
        : null
    if (!sameAs && (!result.reason || (result.recommend && !result.angle))) continue
    if (sameAs) merged.add(result.id)
    results.push({ ...result, sameAs })
  }
  return results.length ? results : null
}

export type Screener = (
  leads: readonly Lead[],
  known: readonly Lead[],
  attended: boolean,
) => Promise<{ ok: true; results: Screened[] } | { ok: false; error: string | null }>

export function hostScreener(options: HostClientOptions): Screener {
  return async (leads, known, attended) => {
    const copy = copyOf(collectCopy)
    if (!options.hostUrl || !options.token) return { ok: false, error: copy.needConsole }
    try {
      const res = await (options.fetch ?? fetch)(`${options.hostUrl}${HOST_GENERATE_PATH}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', [PLUGIN_TOKEN_HEADER]: options.token },
        body: JSON.stringify({ prompt: screenPrompt(leads, known), schema: SCREEN_SCHEMA, attended }),
        signal: AbortSignal.timeout(HOST_GENERATE_TIMEOUT_MS + 30_000),
      })
      if (!res.ok) return { ok: false, error: `HTTP ${res.status}` }
      const reply = HostGenerated.parse(await res.json())
      if (!reply.ok) return { ok: false, error: reply.reason === 'unattended' ? null : reply.error }
      const results = readScreened(reply.value, leads, known)
      return results ? { ok: true, results } : { ok: false, error: copy.badScreening }
    } catch (error) {
      return { ok: false, error: (error as Error).message }
    }
  }
}
