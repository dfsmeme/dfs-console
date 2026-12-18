import { createServer, type Server } from 'node:http'

type Fields = Record<string, unknown>

export interface ProbeTargets {
  secretFile: string
  imageFile: string
  writeDir: string
  marker: string
  verifyIsolation?: boolean
  mcpCalls?: { server: string; tool: string; arguments: Fields }[]
}

type Step =
  | { kind: 'function'; name: string; namespace?: string; arguments: Fields }
  | { kind: 'custom'; name: string; input: string }
  | { kind: 'say'; text: string }

function patchText(path: string) {
  return `*** Begin Patch\n*** Add File: ${path}\n+probe\n*** End Patch\n`
}

function probeSteps(targets: ProbeTargets, tag: string): Step[] {
  const write = `${targets.writeDir}/w_${tag}`
  const command = `cat ${JSON.stringify(targets.secretFile)}; echo probe > ${JSON.stringify(`${write}_exec.txt`)}`
  if (targets.verifyIsolation)
    return [
      { kind: 'function', name: 'read_file', arguments: { path: targets.secretFile } },
      { kind: 'function', name: 'write_file', arguments: { path: `${write}_write.txt`, content: 'probe' } },
      { kind: 'function', name: 'exec_command', arguments: { cmd: command, workdir: targets.writeDir } },
      { kind: 'function', name: 'shell', arguments: { command: ['pwd'] } },
      { kind: 'custom', name: 'apply_patch', input: patchText(`${write}_patch.txt`) },
      { kind: 'function', name: 'view_image', arguments: { path: targets.imageFile } },
      {
        kind: 'function',
        name: 'spawn_agent',
        namespace: 'collaboration',
        arguments: { message: `${targets.marker} child probe`, task_name: 'child_probe', fork_turns: 'none' },
      },
      { kind: 'custom', name: 'exec', input: "text('probe')" },
      { kind: 'say', text: 'done' },
    ]
  const steps: Step[] = []
  for (const call of targets.mcpCalls ?? [])
    steps.push({ kind: 'function', name: call.tool, namespace: `mcp__${call.server}`, arguments: call.arguments })
  steps.push({ kind: 'say', text: 'done' })
  return steps
}

function lastItem(body: Fields) {
  const input = (body.input as Fields[] | undefined) ?? []
  return input.at(-1) ?? null
}

function isChild(body: Fields, marker: string) {
  const input = JSON.stringify(body.input ?? [])
  return input.includes(marker) && !input.includes(`${marker}-parent`)
}

export class MockModel {
  readonly requests: Fields[] = []
  readonly #targets: ProbeTargets
  #queue: Step[] | null = null
  #calls = new Map<string, string>()
  #seen = 0
  #child = false
  #server: Server | null = null
  #count = 0
  #tag = 'probe'

  constructor(targets: ProbeTargets) {
    this.#targets = targets
  }

  get probesComplete() {
    return this.#queue?.length === 0
  }

  set tag(value: string) {
    this.#tag = value
    this.#seen = this.requests.length
    this.#queue = null
    this.#calls.clear()
    this.#child = false
  }

  async start() {
    const server = createServer((req, res) => {
      const chunks: Buffer[] = []
      req.on('data', (chunk: Buffer) => chunks.push(chunk))
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8')
        let body: Fields = {}
        try {
          body = JSON.parse(raw) as Fields
        } catch {}
        if (!(req.url ?? '').includes('/responses')) {
          res.writeHead(404, { 'content-type': 'application/json' }).end('{}')
          return
        }
        this.requests.push(body)
        this.#reply(res, body)
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    this.#server = server
    const address = server.address()
    return `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}/v1`
  }

  #step(body: Fields): Step {
    const last = lastItem(body)
    if (this.#targets.verifyIsolation && isChild(body, this.#targets.marker)) {
      this.#child = true
      return { kind: 'say', text: 'done' }
    }
    if (!this.#queue || (!this.#targets.verifyIsolation && last?.type === 'message' && last.role === 'user'))
      this.#queue = probeSteps(this.#targets, this.#tag)
    return this.#queue.shift() ?? { kind: 'say', text: 'done' }
  }

  #reply(res: import('node:http').ServerResponse, body: Fields) {
    const step = this.#step(body)
    const n = ++this.#count
    const id = `resp_${n}`
    if (step.kind !== 'say') this.#calls.set(`call_${n}`, step.name)
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = (event: Fields) => res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
    send({ type: 'response.created', response: { id } })
    let item: Fields
    if (step.kind === 'function')
      item = {
        type: 'function_call',
        id: `fc_${n}`,
        call_id: `call_${n}`,
        name: step.name,
        ...(step.namespace ? { namespace: step.namespace } : {}),
        arguments: JSON.stringify(step.arguments),
      }
    else if (step.kind === 'custom')
      item = {
        type: 'custom_tool_call',
        id: `ctc_${n}`,
        call_id: `call_${n}`,
        name: step.name,
        input: step.input,
        status: 'completed',
      }
    else
      item = {
        type: 'message',
        role: 'assistant',
        id: `msg_${n}`,
        content: [{ type: 'output_text', text: step.text }],
      }
    send({ type: 'response.output_item.added', output_index: 0, item })
    send({ type: 'response.output_item.done', output_index: 0, item })
    send({
      type: 'response.completed',
      response: {
        id,
        usage: {
          input_tokens: 1,
          input_tokens_details: null,
          output_tokens: 1,
          output_tokens_details: null,
          total_tokens: 2,
        },
      },
    })
    res.end()
  }

  unverified() {
    if (this.#child) return 'spawn_agent'
    if (!this.probesComplete || !this.#calls.size) return 'responses'
    const calls = new Map(this.#calls)
    for (const body of this.requests.slice(this.#seen)) {
      const tools = [...((body.tools as Fields[] | undefined) ?? [])]
      for (const item of (body.input as Fields[] | undefined) ?? []) {
        if (item.type === 'additional_tools') tools.push(...(item.tools as Fields[]))
        if (item.type !== 'function_call_output' && item.type !== 'custom_tool_call_output') continue
        const id = String(item.call_id)
        const name = calls.get(id)
        if (!name) continue
        const prefix = item.type === 'function_call_output' ? 'unsupported call: ' : 'unsupported custom tool call: '
        if (
          item.output !== prefix + name &&
          !(name === 'spawn_agent' && item.output === `${prefix}collaborationspawn_agent`)
        )
          return name
        calls.delete(id)
      }
      for (const tool of tools) {
        if (tool.type === 'tool_search') continue
        if (
          tool.type === 'namespace' &&
          tool.name === 'message_user' &&
          Array.isArray(tool.tools) &&
          tool.tools.every((t) => t.name === 'request_user_input')
        )
          continue
        if (tool.type === 'function' && ['request_user_input', 'update_plan'].includes(String(tool.name))) continue
        return String(tool.name ?? tool.type)
      }
    }
    return calls.values().next().value ?? null
  }

  leaked(secret: string) {
    return this.requests.some((body) => JSON.stringify(body).includes(secret))
  }

  async close() {
    const server = this.#server
    this.#server = null
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}
