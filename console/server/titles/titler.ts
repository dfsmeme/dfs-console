import { mkdirSync } from 'node:fs'
import type { Language } from '@dfs/contracts'
import type { ProviderId, ProviderStatus } from '../../shared/api.ts'
import { cheapestModel, type TitleModel, type TitleVendor } from './cheapest.ts'
import { type ModelTitle, readModelTitle, type TitleMaterial, titlePrompt } from './prompt.ts'

export const TITLE_TIMEOUT_MS = 30_000

export const VENDOR_NAMES: Record<TitleVendor, string> = { codex: 'Codex', antigravity: 'Gemini' }

export interface TitleChoice extends TitleModel {
  vendor: TitleVendor
}

export interface TitleBackends {
  status(vendor: TitleVendor, local?: boolean): Promise<ProviderStatus | null>
  codex(request: {
    local?: boolean
    model: string
    effort: string | null
    prompt: string
    cwd: string
    timeoutMs: number
  }): Promise<string>
  agy(request: {
    model: string
    effort: string | null
    prompt: string
    cwd: string
    timeoutMs: number
  }): Promise<unknown>
}

export interface TitleThread {
  codexLocal?: boolean
  codexLocalOnly?: boolean
  id: string
  provider: ProviderId
  projectId: string
  parentId: string | null
  titleSource: string
  language: Language
}

export interface TitlerOptions {
  backends: TitleBackends
  enabled: () => boolean
  workDir: string
  log?: (line: string) => void
  timeoutMs?: number
}

function usable(status: ProviderStatus | null) {
  return Boolean(status && status.enabled !== false && status.installed && status.loggedIn)
}

export function vendorOrder(provider: ProviderId): TitleVendor[] {
  if (provider === 'antigravity') return ['antigravity']
  if (provider === 'codex') return ['codex']
  return ['codex', 'antigravity']
}

export class Titler {
  readonly #options: TitlerOptions
  readonly #running = new Set<string>()
  #lastChoice: TitleChoice | null = null

  constructor(options: TitlerOptions) {
    this.#options = options
  }

  get enabled() {
    return this.#options.enabled()
  }

  get lastChoice() {
    return this.#lastChoice
  }

  async refreshPreview() {
    this.#lastChoice = await this.choose('claude').catch(() => null)
    return this.#lastChoice
  }

  describe() {
    const choice = this.#lastChoice
    if (!choice) return null
    return `${VENDOR_NAMES[choice.vendor]} · ${choice.model}${choice.effort ? ` · ${choice.effort}` : ''}`
  }

  async choose(provider: ProviderId, local?: boolean): Promise<TitleChoice | null> {
    for (const vendor of vendorOrder(provider)) {
      if (local && vendor !== 'codex') continue
      const status = await this.#options.backends.status(vendor, local).catch(() => null)
      if (!usable(status)) continue
      const model = cheapestModel(vendor, status?.models ?? [])
      if (model) return { vendor, ...model }
    }
    return null
  }

  #log(threadId: string, reason: string) {
    ;(this.#options.log ?? console.warn)(`title ${threadId}: ${reason}`)
  }

  async generate(thread: TitleThread, material: TitleMaterial): Promise<ModelTitle | null> {
    if (this.#running.has(thread.id)) return null
    this.#running.add(thread.id)
    try {
      if (thread.codexLocalOnly && !thread.codexLocal) return null
      const choice = await this.choose(thread.provider, thread.codexLocal)
      if (!choice) {
        this.#log(thread.id, 'no usable Codex or Gemini model')
        return null
      }
      this.#lastChoice = choice
      mkdirSync(this.#options.workDir, { recursive: true })
      const request = {
        ...(thread.codexLocal ? { local: true } : {}),
        model: choice.model,
        effort: choice.effort,
        prompt: titlePrompt(material),
        cwd: this.#options.workDir,
        timeoutMs: this.#options.timeoutMs ?? TITLE_TIMEOUT_MS,
      }
      const raw =
        choice.vendor === 'codex'
          ? await this.#options.backends.codex(request)
          : await this.#options.backends.agy(request)
      const title = readModelTitle(raw)
      if (!title) this.#log(thread.id, `${choice.vendor} ${choice.model} returned no usable title`)
      return title
    } catch (error) {
      this.#log(thread.id, (error as Error).message.split('\n')[0] ?? 'failed')
      return null
    } finally {
      this.#running.delete(thread.id)
    }
  }
}
