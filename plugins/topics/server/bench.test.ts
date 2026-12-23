import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { filmBrowser, findOnPath } from '@dfs/plugin-server/render-browser'
import { describe, expect, it } from 'vitest'
import { Bench } from './bench.ts'
import { BenchError } from './screen.ts'
import { later, P1, P2, tempDir } from './testing.ts'

const canRecord = Boolean(filmBrowser() && findOnPath('ffmpeg') && findOnPath('ffprobe'))

const PAGE = `<!doctype html><meta charset="utf-8"><title>计数页</title>
<button id="b" style="position:absolute;left:100px;top:100px;width:200px;height:60px">加一</button>
<input id="i" style="position:absolute;left:100px;top:220px;width:300px;height:40px" placeholder="名字">
<i style="position:absolute;left:600px;top:20px;width:6px;height:6px;background:green;animation:beat 1s infinite"></i>
<style>@keyframes beat{50%{opacity:.2}}</style>
<input id="p" type="password" style="position:absolute;left:100px;top:300px;width:300px;height:40px">
<script>let n=0;b.onclick=()=>{n+=1;b.textContent='点了 '+n+' 次'};i.oninput=()=>{document.title='你好 '+i.value}</script>`

async function site() {
  const server = createServer((_req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  later(() => void server.close())
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
}

describe('网页实测', () => {
  it('没有浏览器、地址不对时说明原因', async () => {
    const bench = new Bench({ browser: () => null })
    await expect(bench.open(P1, 'otl_1', '看', { url: 'https://x.example' })).rejects.toThrow(BenchError)
    await expect(new Bench().open(P1, 'otl_1', '看', { url: 'file:///etc/passwd' })).rejects.toThrow(BenchError)
  })

  it.runIf(canRecord)('真的点、真的输入，录屏和步骤对得上', { timeout: 90_000 }, async () => {
    const bench = new Bench()
    later(() => bench.close())
    const url = await site()
    const { id, text } = await bench.open(P1, 'otl_1', '按钮能计数', { url })
    expect(text).toContain('button (200,130) 加一')
    const clicked = await bench.act(P1, id, { action: 'click', why: '点一次', x: 200, y: 130 })
    expect(clicked.text).toContain('点了 1 次')
    await bench.act(P1, id, { action: 'click', why: '选中输入框', x: 200, y: 240 })
    const typed = await bench.act(P1, id, { action: 'type', why: '输入名字', text: '小明' })
    expect(typed.title).toBe('你好 小明')
    await bench.act(P1, id, { action: 'click', why: '选中密码框', x: 200, y: 320 })
    await expect(bench.act(P1, id, { action: 'type', why: '输密码', text: 'x' })).rejects.toThrow(BenchError)
    await expect(bench.act(P2, id, { action: 'wait', why: '别的项目' })).rejects.toThrow(BenchError)
    await new Promise((resolve) => setTimeout(resolve, 4000))
    const file = path.join(tempDir(), 'out', '录屏.mp4')
    const save = (results: string[]) => bench.finish(P1, id, results, '能计数', true, async () => file)
    await expect(save(['只有一条'])).rejects.toThrow(BenchError)
    const { test } = await save(['打开', '变成一次', '选中', '标题变了', '选中'])
    expect(test).toMatchObject({ goal: '按钮能计数', passed: true, url })
    expect(test.steps.map((step) => step.result)).toEqual(['打开', '变成一次', '选中', '标题变了', '选中'])
    expect(test.seconds).toBeLessThan(15)
    expect(test.steps.every((step, at) => at === 0 || (step.at ?? 0) >= (test.steps[at - 1]?.at ?? 0))).toBe(true)
    const probe = JSON.parse(
      execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], {
        encoding: 'utf8',
      }),
    )
    expect(probe.streams[0]).toMatchObject({ codec_name: 'h264', width: 1920, height: 1080 })
    expect(Math.abs(Number(probe.format.duration) - test.seconds)).toBeLessThan(0.5)
    await bench.done(P1, id)
    expect(bench.busy).toBe(false)
    expect(existsSync(file)).toBe(true)
    await expect(bench.act(P1, id, { action: 'wait', why: '结束后' })).rejects.toThrow(BenchError)
  })
})
