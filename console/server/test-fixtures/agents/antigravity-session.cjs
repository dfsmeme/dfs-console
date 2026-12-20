const { appendFileSync, existsSync, readFileSync, unlinkSync, writeFileSync } = require('node:fs')
const { basename, join } = require('node:path')
const { createInterface } = require('node:readline')
const { setTimeout: delay } = require('node:timers/promises')

const dir = process.env.HOME
const release = process.env.REVISION
const events = join(dir, 'events')
const trace = (line) => appendFileSync(events, `${release} ${line}\n`)
const flag = (name) => existsSync(join(dir, name))
const record = (id) => join(dir, 'store', id)
const wait = async (event) => {
  trace(event)
  while (flag(event)) {
    if (flag(`crash ${event}`)) {
      unlinkSync(join(dir, `crash ${event}`))
      process.exit(2)
    }
    await delay(10)
  }
}
const [, , command, ...args] = process.argv

if (command === '--version') {
  trace('version')
  process.stdout.write(release === 'B' ? '1.5.32' : '1.5.25')
} else if (command === 'acp') {
  let ignoreTerm = false
  process.on('SIGTERM', () => {
    trace('acp-term')
    if (!ignoreTerm) process.exit(0)
  })
  const recorded = (method) => require(process.env.FIXTURE).find((message) => message.response === method).result
  const sessions = new Map()
  const option = (configOptions, id) => configOptions?.find((entry) => entry.id === id)
  const notification = (sessionId, configOptions) => ({
    method: 'session/update',
    params: { sessionId, update: { sessionUpdate: 'config_option_update', configOptions } },
  })
  const open = (id, result) => {
    const options = structuredClone(result.configOptions)
    const key = result.sessionId
    sessions.set(key, options)
    for (const name of ['model', 'thought_level']) {
      if (!flag(`duplicate ${name}`)) continue
      const copy = { ...option(options, name) }
      if (!flag('same value')) copy.currentValue = name === 'model' ? 'gemini-4-carbon' : 'low'
      result.configOptions = flag('reverse') ? [copy, ...options] : [...options, copy]
    }
    if (flag(`after open ${key}`)) {
      option(options, 'model').currentValue = 'gemini-4-carbon'
      return process.stdout.write(lineOf({ id, result }) + lineOf(notification(key, options)))
    }
    send({ id, result })
  }
  const lineOf = (body) => `${JSON.stringify({ jsonrpc: '2.0', ...body })}\n`
  const send = (body) => process.stdout.write(lineOf(body))
  createInterface({ input: process.stdin }).on('line', async (line) => {
    const { id, method, params } = JSON.parse(line)
    const reply = (result) => send({ id, result })
    if (method === 'initialize') {
      await wait(`init ${process.env.PROFILE}`)
      return reply(recorded(method))
    }
    if (method === 'session/new') {
      const kind = basename(params.cwd)
      if (flag(`auth ${kind}`)) {
        const error = { code: -32000, message: 'Authentication required' }
        if (flag('auth data')) error.data = {}
        return send({ id, error })
      }
      const sessionId = readFileSync(join(dir, `id-${kind}`), 'utf8')
      if (!existsSync(record(sessionId))) writeFileSync(record(sessionId), kind)
      if (flag(`exit ${kind}`)) process.exit(2)
      if (flag(`reject ${kind}`)) return send({ id, error: { code: -32001, message: 'failed' } })
      if (flag(`stubborn ${kind}`)) {
        ignoreTerm = true
        trace(`stubborn ${process.pid}`)
      }
      await wait(`new ${kind}`)
      const result = { ...recorded(method), sessionId }
      if (flag('no options')) delete result.configOptions
      if (flag('no models')) delete result.models
      const info = {
        method: 'session/update',
        params: { sessionId, update: { sessionUpdate: 'session_info_update', title: 'test' } },
      }
      if (flag(`missing ${kind}`)) delete result.sessionId
      trace(`reply ${kind}`)
      if (flag(`early ${kind}`)) return process.stdout.write(lineOf(info) + lineOf({ id, result }))
      if (flag(`batch ${kind}`)) {
        sessions.set(sessionId, structuredClone(result.configOptions))
        return process.stdout.write(lineOf({ id, result }) + lineOf(info))
      }
      open(id, result)
      if (flag(`split ${kind}`)) {
        await delay(15)
        send(info)
      }
      return
    }
    const { sessionId } = params
    if (method === 'session/resume') {
      trace(`resume ${sessionId}`)
      const response = { ...recorded('session/new'), sessionId }
      return open(id, response)
    }
    if (method === 'session/set_config_option') {
      await wait(`configure ${sessionId}`)
      const configOptions = sessions.get(sessionId)
      const target = option(configOptions, params.configId)
      await wait(`set ${sessionId} ${params.configId} ${params.value}`)
      if (target && !flag('unchanged')) target.currentValue = params.value
      if (flag(`duplicate after ${params.configId}`)) {
        const copy = { ...option(configOptions, 'thought_level') }
        copy.currentValue = copy.currentValue === 'low' ? 'high' : 'low'
        return reply({ configOptions: [...configOptions, copy] })
      }
      if (params.configId === 'mode' && flag('mode changes model')) {
        const confirmed = lineOf({ id, result: { configOptions } })
        option(configOptions, 'model').currentValue = 'gemini-4-carbon'
        if (flag('mode notice')) return process.stdout.write(confirmed + lineOf(notification(sessionId, configOptions)))
        if (flag('mode conflict')) return reply({ configOptions, models: { currentModelId: 'gemini-4-neon-high' } })
      }
      if (params.configId === 'thought_level') {
        const confirmed = lineOf({ id, result: { configOptions } })
        const changed = structuredClone(configOptions)
        option(changed, 'thought_level').currentValue = 'high'
        const notice = lineOf(notification(sessionId, changed))
        if (flag(`before ${sessionId}`)) return process.stdout.write(notice + confirmed)
        if (flag(`after ${sessionId}`) || flag(`later ${sessionId}`)) {
          if (flag(`later ${sessionId}`)) {
            process.stdout.write(confirmed)
            await delay(70)
          }
          sessions.set(sessionId, changed)
          process.stdout.write((flag(`later ${sessionId}`) ? '' : confirmed) + notice)
          return trace(`changed ${sessionId}`)
        }
      }
      return reply({ configOptions })
    }
    if (method === 'session/cancel') return trace(`cancel ${sessionId}`)
    if (method === 'session/close') await wait(`close ${sessionId}`)
    if (method === 'session/prompt') {
      const options = sessions.get(sessionId)
      trace(
        `actual ${sessionId} ${option(options, 'model')?.currentValue} ${option(options, 'thought_level')?.currentValue}`,
      )
      if (flag('split title')) await delay(45)
      await wait(`prompt ${sessionId}`)
      const content = { type: 'text', text: '{"title":"模型清单","needsRefinement":false}' }
      send({
        method: 'session/update',
        params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content } },
      })
      return reply({ stopReason: 'end_turn' })
    }
    reply({})
  })
} else {
  trace(`unexpected ${command} ${args.join(' ')}`)
  process.exit(1)
}
