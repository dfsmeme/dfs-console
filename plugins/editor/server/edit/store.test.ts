import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { EDIT_FILE, type ToolFileWrite } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadEdit, NO_EDIT, saveEdit } from './store.ts'

let dir: string
const html = () => readFileSync(path.join(dir, 'index.html'), 'utf8')

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'edit-store-'))
  writeFileSync(
    path.join(dir, 'index.html'),
    '<!-- <meta name="dfs-video" content="duration=1"> -->\n<meta name="dfs-video" content="width=160, height=90, fps=30, duration=2">',
  )
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const text = (duration: number) => ({
  version: 1,
  layers: [{ kind: 'text', id: 't', start: 0, duration, text: '字' }],
})

describe('剪辑文件', () => {
  it('第一次改时建出来，图层比片子长时把片长撑开', async () => {
    const files: ToolFileWrite[] = []
    const saved = await saveEdit(dir, { revision: NO_EDIT, doc: text(3) }, { prefix: 'video/', files })
    expect(saved).toMatchObject({ ok: true, extended: true, video: { duration: 3 } })
    expect(html()).toContain('duration=1">')
    expect(html()).toContain('duration=3">')
    expect(files.map((file) => file.path).sort()).toEqual(['video/edit.json', 'video/index.html'])
    expect(await loadEdit(dir)).toMatchObject({ ok: true, revision: saved.ok && saved.revision })
  })

  it('读过之后被别处改过就不写，同时写的只成一个', async () => {
    const both = await Promise.all([1, 2].map((n) => saveEdit(dir, { revision: NO_EDIT, doc: text(n) })))
    expect(both.map(({ ok }) => ok)).toEqual([true, false])
    expect(both[1]).toMatchObject({ conflict: true })
    expect(await loadEdit(dir)).toMatchObject({ doc: { layers: [{ duration: 1 }] } })
  })

  it('不合格的内容不写进文件，手动改短片长不短过图层', async () => {
    const bad = await saveEdit(dir, { revision: NO_EDIT, doc: { version: 1, layers: [{ kind: 'text' }] } })
    expect(bad).toMatchObject({ ok: false, conflict: false })
    expect((await loadEdit(dir)).revision).toBe(NO_EDIT)
    const saved = await saveEdit(dir, { revision: NO_EDIT, doc: text(1), duration: 0.5 })
    expect(saved).toMatchObject({ ok: true, video: { duration: 1 } })
  })

  it('写坏的文件报得出问题', async () => {
    writeFileSync(path.join(dir, EDIT_FILE), '{')
    expect(await loadEdit(dir)).toMatchObject({ ok: false })
  })
})
