import { spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { codexForkedNotice } from '../../shared/codex-auth.ts'
import { type CodexAuthSource, CodexProvider, CodexSession } from '../agents/codex.ts'
import type { CodexCredential } from '../agents/codex-auth.ts'
import { processReleased, spawnAppServer } from '../agents/codex-rpc.ts'
import { defaultSessionConfig } from '../agents/session-config.ts'
import type { RemoteCodexPlace, TurnOutcome } from '../agents/types.ts'
import { tempDir } from '../testing.ts'
import { sandboxLaunch } from './sandbox.ts'

type Fields = Record<string, unknown>
type Method = CodexCredential['method']

const codexPath = defaultSessionConfig('codex', process.env).executable ?? ''
const runnable =
  process.env.DFS_TEST_REMOTE_SANDBOX === '1' ||
  (process.platform === 'linux' && Boolean(codexPath) && spawnSync('bwrap', ['--version']).status === 0)

const OPENAI = 'https://api.openai.com/v1'
const PROVIDER: Record<Method, string> = { chatgpt: 'openai_chatgpt_plan', apiKey: 'openai_api_key' }
const TOKEN: Record<Method, string> = { chatgpt: 'synthetic-access-token', apiKey: 'synthetic-api-key' }

class FakeModel {
  readonly requests: { auth: string; body: Fields }[] = []
  readonly other: string[] = []
  #server: Server | null = null

  async start() {
    const server = createServer((req, res) => {
      const chunks: Buffer[] = []
      req.on('data', (chunk: Buffer) => chunks.push(chunk))
      req.on('end', () => {
        if (req.method !== 'POST' || !(req.url ?? '').endsWith('/responses')) {
          this.other.push(`${req.method} ${req.url}`)
          res.writeHead(404, { 'content-type': 'application/json' }).end('{}')
          return
        }
        this.requests.push({
          auth: String(req.headers.authorization ?? ''),
          body: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'),
        })
        const n = this.requests.length
        const item = {
          type: 'message',
          role: 'assistant',
          id: `msg_${n}`,
          content: [{ type: 'output_text', text: 'ok' }],
        }
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        const send = (event: Fields) => res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
        send({ type: 'response.created', response: { id: `resp_${n}` } })
        send({ type: 'response.output_item.added', output_index: 0, item })
        send({ type: 'response.output_item.done', output_index: 0, item })
        send({
          type: 'response.completed',
          response: { id: `resp_${n}`, usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } },
        })
        res.end()
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    this.#server = server
    const address = server.address()
    return `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}/v1`
  }

  async close() {
    const server = this.#server
    this.#server = null
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

describe.skipIf(!runnable)('换登录方式后接着用 Codex 会话（0206，真 Codex 程序 + 回环假模型）', () => {
  let data: ReturnType<typeof tempDir>
  let models: Record<Method, FakeModel>
  let urls: Record<Method, string>
  let exits: Promise<unknown>[]

  beforeEach(async () => {
    data = tempDir('dfs-codex-login-switch-')
    exits = []
    models = { chatgpt: new FakeModel(), apiKey: new FakeModel() }
    urls = { chatgpt: await models.chatgpt.start(), apiKey: await models.apiKey.start() }
  })

  afterEach(async () => {
    await models.chatgpt.close()
    await models.apiKey.close()
    await Promise.all(exits)
    data.remove()
  })

  function loopback(args: string[]) {
    const next = args.map((arg) => {
      for (const method of ['chatgpt', 'apiKey'] as const)
        if (arg === `model_providers.${PROVIDER[method]}.base_url="${OPENAI}"`)
          return `model_providers.${PROVIDER[method]}.base_url="${urls[method]}"`
      return arg
    })
    expect(next.join('\n')).not.toContain('api.openai.com')
    return next
  }

  function rig(remote: RemoteCodexPlace | undefined, previous: string | null) {
    const state: { method: Method } = { method: 'chatgpt' }
    const log = { methods: [] as string[], providers: [] as string[], launchers: [] as string[] }
    const notices: string[] = []
    const ids: string[] = []
    let resolveEnd: (outcome: TurnOutcome) => void = () => {}
    const provider = new CodexProvider({
      config: () => ({
        ...defaultSessionConfig('codex', {}),
        executable: codexPath,
        configDir: join(data.dir, 'shared-codex'),
        env: {},
        launchArgs: [],
      }),
      auth: {
        credential: async () => ({ method: state.method, token: TOKEN[state.method], clientId: null }),
        unauthorized: () => 'lost',
        summary: () => ({ usable: true, email: null, plan: null, problem: null }),
        state: () => ({ method: state.method, apiKey: true, accounts: [], pending: null, error: null, notice: null }),
      } satisfies CodexAuthSource,
      codexHome: join(data.dir, 'console', 'codex-home'),
      spawn: (executable, env, handlers, args = ['app-server'], cwd) => {
        const launched = loopback(args)
        log.launchers.push(basename(executable))
        log.providers.push(launched.flatMap((arg) => /^model_provider="(.+)"$/.exec(arg)?.slice(1) ?? []).join(','))
        const proc = spawnAppServer(executable, env, handlers, launched, cwd)
        exits.push(processReleased(proc))
        const request = proc.rpc.request.bind(proc.rpc)
        proc.rpc.request = (name, params) => {
          log.methods.push(name)
          return request(name, params)
        }
        return proc
      },
    })
    const session = new CodexSession(provider, {
      threadId: 'thr_login_switch',
      cwd: remote ? remote.workDir : join(data.dir, 'project'),
      providerSessionId: previous,
      resume: Boolean(previous),
      model: 'gpt-6.2-sol',
      permissionMode: 'supervised',
      mcpServers: [],
      remote,
      sink: {
        item: (id, item) => {
          if (item.type === 'notice' && !id.endsWith(':preparing')) notices.push(item.text)
        },
        image: () => null,
        approval: async () => ({ decision: 'decline', feedback: null }),
        providerSession: (id) => ids.push(id),
        turnEnded: (outcome) => resolveEnd(outcome),
      },
    })
    let current = previous
    return {
      async send(method: Method, text: string) {
        if (state.method !== method) {
          state.method = method
          provider.disconnect()
        }
        for (const list of [log.methods, log.providers, log.launchers, notices, ids]) list.length = 0
        const sent = { chatgpt: models.chatgpt.requests.length, apiKey: models.apiKey.requests.length }
        const ended = new Promise<TurnOutcome>((resolve) => {
          resolveEnd = resolve
        })
        const outcome = await session
          .startTurn({ turnId: `turn-${text}`, text, model: 'gpt-6.2-sol', permissionMode: 'supervised' })
          .then(
            () => ended,
            (error: Error) => ({ status: 'rejected', error: error.message }) as const,
          )
        const delivered = (which: Method) =>
          models[which].requests.slice(sent[which]).map(({ auth, body }) => {
            const said = JSON.stringify(body.input ?? [])
            return { auth, history: said.includes('DFS-FIRST'), text: said.includes(text) }
          })
        const before = current
        current = ids.at(-1) ?? current
        return {
          outcome:
            outcome.status === 'completed'
              ? 'completed'
              : `${outcome.status}: ${'error' in outcome ? outcome.error : ''}`,
          session: current,
          changed: current !== before,
          newIds: ids.length,
          methods: log.methods.filter((name) =>
            ['thread/start', 'thread/resume', 'thread/fork', 'turn/start'].includes(name),
          ),
          launchers: [...new Set(log.launchers)],
          providers: [...new Set(log.providers)],
          notices: notices.map((notice) => (notice === codexForkedNotice() ? 'fork' : notice)),
          delivered: { chatgpt: delivered('chatgpt'), apiKey: delivered('apiKey') },
        }
      },
      async close() {
        await session.close()
        await provider.shutdown()
      },
    }
  }

  async function turn(method: Method, remote: RemoteCodexPlace | undefined, previous: string | null, text: string) {
    const one = rig(remote, previous)
    try {
      return await one.send(method, text)
    } finally {
      await one.close()
      await Promise.all(exits)
    }
  }

  const places = {
    本机: () => undefined,
    远程: () => {
      const root = join(data.dir, 'console', 'remote', 'sessions', 'thr_login_switch')
      const place: RemoteCodexPlace = {
        key: 'thr_login_switch',
        home: join(root, 'codex-home'),
        workDir: join(root, 'work'),
        isolation: () => 'login-switch',
      }
      mkdirSync(place.home, { recursive: true, mode: 0o700 })
      mkdirSync(place.workDir, { recursive: true, mode: 0o700 })
      return place
    },
  }

  const cases = [
    ['chatgpt', 'apiKey'],
    ['apiKey', 'chatgpt'],
    ['chatgpt', 'chatgpt'],
    ['apiKey', 'apiKey'],
  ] as const
  const matrix = (['本机', '远程'] as const).flatMap((where) =>
    (['重启后', '不重启'] as const).flatMap((when) => cases.map(([from, to]) => [where, when, from, to] as const)),
  )

  it.each(matrix)(
    '%s会话%s：%s 开的会话换成 %s 后接着发',
    async (where, when, from, to) => {
      if (where === '本机') mkdirSync(join(data.dir, 'project'))
      const place = places[where]()
      const live = when === '不重启' ? rig(place, null) : null
      const send = (method: Method, previous: string | null, text: string) =>
        live ? live.send(method, text) : turn(method, place, previous, text)
      try {
        const switched = from !== to
        const other = (method: Method) => (method === 'chatgpt' ? 'apiKey' : 'chatgpt')
        const launcher = basename(
          place ? sandboxLaunch({ ...place, executable: codexPath }, [], {}).command : codexPath,
        )
        const reached = (method: Method) => ({
          [method]: [{ auth: `Bearer ${TOKEN[method]}`, history: true, text: true }],
          [other(method)]: [],
        })
        const first = await send(from, null, 'DFS-FIRST')
        expect(first).toEqual({
          outcome: 'completed',
          session: expect.any(String),
          changed: true,
          newIds: 1,
          methods: ['thread/start', 'turn/start'],
          launchers: [launcher],
          providers: [PROVIDER[from]],
          notices: [],
          delivered: reached(from),
        })
        const sessions = join(place ? place.home : join(data.dir, 'console', 'codex-home'), 'sessions')
        const rollout = (id: string | null) => {
          const name = readdirSync(sessions, { recursive: true, encoding: 'utf8' }).find(
            (entry) => Boolean(id) && entry.endsWith(`${id}.jsonl`),
          )
          return name ? readFileSync(join(sessions, name), 'utf8') : null
        }
        const original = rollout(first.session)
        expect(original).toContain('DFS-FIRST')
        const second = await send(to, first.session, 'DFS-SECOND')
        const resumes = live && !switched ? [] : ['thread/resume']
        expect(second).toEqual({
          outcome: 'completed',
          session: switched ? expect.not.stringMatching(`^${first.session}$`) : first.session,
          changed: switched,
          newIds: switched ? 1 : 0,
          methods: [...resumes, ...(switched ? ['thread/fork'] : []), 'turn/start'],
          launchers: live && !switched ? [] : [launcher],
          providers: live && !switched ? [] : [PROVIDER[to]],
          notices: switched ? ['fork'] : [],
          delivered: reached(to),
        })
        if (switched) {
          const after = rollout(first.session) ?? ''
          expect(after.startsWith(original ?? '')).toBe(true)
          const added = after.slice(original?.length).split('\n').filter(Boolean)
          expect(added.map((line) => JSON.parse(line).payload?.type)).toEqual(
            place ? added.map(() => 'thread_settings_applied') : [],
          )
        }
        const third = await send(to, second.session, 'DFS-THIRD')
        expect(third).toEqual({
          outcome: 'completed',
          session: second.session,
          changed: false,
          newIds: 0,
          methods: live ? ['turn/start'] : ['thread/resume', 'turn/start'],
          launchers: live ? [] : [launcher],
          providers: live ? [] : [PROVIDER[to]],
          notices: [],
          delivered: reached(to),
        })
        expect([...models.chatgpt.other, ...models.apiKey.other].filter((line) => !line.startsWith('GET '))).toEqual([])
        if (place) expect(readdirSync(place.workDir)).toEqual([])
      } finally {
        await live?.close()
      }
    },
    120_000,
  )
})
