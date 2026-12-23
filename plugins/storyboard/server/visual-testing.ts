import { randomUUID } from 'node:crypto'

export interface MockCall {
  method: string
  path: string
  headers: Record<string, string>
  body: Record<string, unknown> | null
  file: { name: string; type: string; size: number } | null
}

export interface MockJob {
  id: string
  platform: 'fal' | 'heygen'
  state: 'queued' | 'making' | 'done' | 'failed' | 'cancelled'
}

export class MockPlatforms {
  readonly origin: string
  readonly calls: MockCall[] = []
  readonly jobs: MockJob[] = []
  readonly assets = new Set<string>()
  video: Uint8Array = new TextEncoder().encode('mock video')
  answer: ((call: MockCall) => Response | Promise<Response> | null) | null = null

  constructor(origin: string) {
    this.origin = origin
  }

  submissions() {
    return this.calls.filter(({ method, path }) => method === 'POST' && path !== '/v3/assets')
  }

  latest() {
    const job = this.jobs.at(-1)
    if (!job) throw new Error('no job submitted')
    return job
  }

  readonly fetch: typeof fetch = async (input, init) => this.handle(new Request(input as string, init as RequestInit))

  async handle(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url)
    const call: MockCall = {
      method: request.method,
      path: pathname,
      headers: Object.fromEntries(request.headers),
      body: null,
      file: null,
    }
    if (request.headers.get('content-type')?.startsWith('multipart/')) {
      const file = (await request.formData()).get('file')
      if (file instanceof File) call.file = { name: file.name, type: file.type, size: file.size }
    } else if (request.method === 'POST') call.body = (await request.json()) as Record<string, unknown>
    this.calls.push(call)
    const answered = await this.answer?.(call)
    if (answered) return answered
    if (pathname.startsWith('/video/')) return new Response(new Uint8Array(this.video))
    return pathname.startsWith('/v3/') ? this.#heygen(call) : this.#fal(call)
  }

  #job(id: string | undefined) {
    return this.jobs.find((job) => job.id === id)
  }

  #start(platform: MockJob['platform']) {
    const job: MockJob = { id: randomUUID(), platform, state: 'queued' }
    this.jobs.push(job)
    return job
  }

  #fal({ method, path, headers }: MockCall) {
    if (!headers.authorization?.startsWith('Key ')) return Response.json({ detail: 'No key' }, { status: 401 })
    const [, id, action] = /\/requests\/([^/]+)(?:\/(status|cancel))?$/.exec(path) ?? []
    if (method === 'POST') {
      const job = this.#start('fal')
      const base = `${this.origin}/fal-ai/kling-video/requests/${job.id}`
      return Response.json({
        request_id: job.id,
        status_url: `${base}/status`,
        response_url: base,
        cancel_url: `${base}/cancel`,
      })
    }
    const job = this.#job(id)
    if (!job) return Response.json({ status: 'NOT_FOUND' }, { status: 404 })
    if (action === 'cancel') {
      if (job.state === 'queued') {
        job.state = 'cancelled'
        return Response.json({ status: 'OK' })
      }
      if (job.state === 'making') return Response.json({ status: 'CANCELLATION_REQUESTED' }, { status: 202 })
      return Response.json({ status: 'ALREADY_COMPLETED' }, { status: 400 })
    }
    if (action !== 'status') return Response.json({ video: { url: `${this.origin}/video/${job.id}.mp4` } })
    if (job.state === 'queued') return Response.json({ status: 'IN_QUEUE', queue_position: 2 }, { status: 202 })
    if (job.state === 'making') return Response.json({ status: 'IN_PROGRESS' }, { status: 202 })
    const error = {
      failed: { error: 'Input rejected', error_type: 'content_policy' },
      cancelled: { error: 'Cancelled', error_type: 'client_cancelled' },
      done: {},
    }[job.state]
    return Response.json({ status: 'COMPLETED', ...error })
  }

  #heygen({ method, path, headers }: MockCall) {
    if (!headers['x-api-key'])
      return Response.json({ error: { code: 'unauthorized', message: 'No key' } }, { status: 401 })
    const id = path.split('/').at(-1)
    if (path === '/v3/assets') {
      const asset = `asset_${randomUUID()}`
      this.assets.add(asset)
      return Response.json({ data: { asset_id: asset } })
    }
    if (method === 'DELETE') {
      if (this.assets.delete(id ?? '')) return Response.json({ data: { deleted: true } })
      return Response.json({ error: { code: 'asset_not_found', message: 'Not found' } }, { status: 404 })
    }
    if (method === 'POST')
      return Response.json({ data: { video_id: this.#start('heygen').id, status: 'pending' } }, { status: 202 })
    const job = this.#job(id)
    if (!job) return Response.json({ error: { code: 'video_not_found', message: 'Not found' } }, { status: 404 })
    const status = {
      queued: 'pending',
      making: 'processing',
      done: 'completed',
      failed: 'failed',
      cancelled: 'cancelled',
    }
    return Response.json({
      data: {
        video_id: job.id,
        status: status[job.state],
        ...(job.state === 'done' ? { video_url: `${this.origin}/video/${job.id}.mp4` } : {}),
        ...(job.state === 'failed' ? { failure_code: 'moderation_rejected', failure_message: 'Input rejected' } : {}),
      },
    })
  }
}
