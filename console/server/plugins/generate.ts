import { mkdirSync } from 'node:fs'
import { copyOf, HOST_GENERATE_TIMEOUT_MS, type HostGenerate, type HostGenerated } from '@dfs/contracts'
import { generateCopy } from '../copy/plugins/generate.ts'
import type { TitleChoice } from '../titles/titler.ts'

export interface GenerateRequest {
  local: boolean
  model: string
  effort: string | null
  prompt: string
  schema: Record<string, unknown>
  cwd: string
  timeoutMs: number
}

export interface PluginGeneratorOptions {
  usesLocalCodex: () => Promise<boolean>
  usesApiKey: () => boolean
  choose: (local: boolean) => Promise<TitleChoice | null>
  effortFor?: (choice: TitleChoice, local: boolean) => Promise<string | null>
  codex: (request: GenerateRequest) => Promise<string>
  agy: (request: GenerateRequest) => Promise<string>
  workDir: string
  timeoutMs?: number
}

export function readGenerated(raw: string): unknown {
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end < start) return undefined
  try {
    return JSON.parse(raw.slice(start, end + 1))
  } catch {
    return undefined
  }
}

export class PluginGenerator {
  readonly #options: PluginGeneratorOptions
  readonly #running = new Set<string>()

  constructor(options: PluginGeneratorOptions) {
    this.#options = options
  }

  async generate(pluginId: string, input: HostGenerate): Promise<HostGenerated> {
    const copy = copyOf(generateCopy)
    if (this.#running.has(pluginId)) return { ok: false, reason: 'busy', error: copy.busy }
    this.#running.add(pluginId)
    try {
      const unattended = { ok: false, reason: 'unattended', error: copy.unattended } as const
      if (!input.attended && !this.#options.usesApiKey()) return unattended
      const local = await this.#options.usesLocalCodex()
      const choice = await this.#options.choose(local)
      if (!choice) return { ok: false, reason: 'unavailable', error: copy.unavailable }
      if (!input.attended && (choice.vendor !== 'codex' || local)) return unattended
      mkdirSync(this.#options.workDir, { recursive: true })
      const codex = choice.vendor === 'codex'
      const request: GenerateRequest = {
        local: local && codex,
        model: choice.model,
        effort: (await this.#options.effortFor?.(choice, local)) ?? choice.effort,
        prompt: codex ? input.prompt : `${input.prompt}\n\nJSON Schema:\n${JSON.stringify(input.schema)}`,
        schema: input.schema,
        cwd: this.#options.workDir,
        timeoutMs: this.#options.timeoutMs ?? HOST_GENERATE_TIMEOUT_MS,
      }
      const value = readGenerated(await (codex ? this.#options.codex(request) : this.#options.agy(request)))
      if (value === undefined) return { ok: false, reason: 'failed', error: copy.badReply }
      return { ok: true, value, model: choice.model }
    } catch (error) {
      return { ok: false, reason: 'failed', error: (error as Error).message.split('\n')[0] || copy.badReply }
    } finally {
      this.#running.delete(pluginId)
    }
  }
}
