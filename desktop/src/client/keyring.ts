import type { KeyringState } from './ui-state.ts'

export interface KeyringSource {
  available: () => Promise<boolean>
  backend: () => string
  platform: NodeJS.Platform
}

export class KeyringCheck {
  readonly #source: KeyringSource
  #probe: Promise<boolean> | null = null

  constructor(source: KeyringSource) {
    this.#source = source
  }

  async state(timeoutMs: number): Promise<KeyringState> {
    this.#probe ??= this.#source.available().catch(() => false)
    let timer: NodeJS.Timeout | undefined
    const timeout = new Promise<false>((done) => {
      timer = setTimeout(() => done(false), timeoutMs)
    })
    const available = await Promise.race([this.#probe, timeout])
    clearTimeout(timer)
    if (!available) return 'none'
    if (this.#source.platform === 'linux') {
      const backend = this.#source.backend()
      if (backend === 'basic_text' || backend === 'unknown') return 'weak'
    }
    return 'system'
  }
}
