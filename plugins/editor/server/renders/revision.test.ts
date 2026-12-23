import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { gitBlobId, HYPERFRAMES_GENERATED, parseStatusPaths, readRevision, sameAsRecorded } from './revision.ts'

let repo: string

function git(...args: string[]) {
  execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', ...args], { cwd: repo, stdio: 'ignore' })
}

function write(rel: string, text: string) {
  mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true })
  writeFileSync(path.join(repo, rel), text)
}

beforeEach(() => {
  repo = mkdtempSync(path.join(tmpdir(), 'dfs-revision-'))
  git('init', '-q')
  write('remotion/src/Main.tsx', 'a')
  write('remotion/.gitignore', 'out/\n')
  write('progress.md', 'r1')
  git('add', '.')
  git('commit', '-qm', 'init')
})

afterEach(() => rmSync(repo, { recursive: true, force: true }))

const scope = () => path.join(repo, 'remotion')

describe('readRevision', () => {
  it('matches git’s own blob ids', () => {
    expect(gitBlobId(Buffer.from('a'))).toBe(
      execFileSync('git', ['hash-object', '--stdin'], { input: 'a' }).toString().trim(),
    )
  })

  it('is clean right after a commit and changes with the content of the Remotion project only', async () => {
    const clean = await readRevision(repo, scope())
    expect(clean).toMatchObject({ dirty: false, commit: expect.stringMatching(/^[0-9a-f]{40}$/) })
    write('progress.md', 'r2')
    write('remotion/out/demo_r1.mp4', 'video')
    expect((await readRevision(repo, scope())).fingerprint).toBe(clean.fingerprint)
    write('remotion/src/Main.tsx', 'b')
    const edited = await readRevision(repo, scope())
    expect(edited).toMatchObject({ dirty: true, commit: clean.commit })
    expect(edited.fingerprint).not.toBe(clean.fingerprint)
  })

  it('keeps the same fingerprint when the same content gets committed', async () => {
    write('remotion/src/Scene.tsx', 'new')
    const dirty = await readRevision(repo, scope())
    git('add', '.')
    git('commit', '-qm', 'scene')
    const committed = await readRevision(repo, scope())
    expect(committed.dirty).toBe(false)
    expect(committed.commit).not.toBe(dirty.commit)
    expect(committed.fingerprint).toBe(dirty.fingerprint)
  })

  it('excludes only the verified output from untracked and staged changes at the project root', async () => {
    const outputs = { files: new Set(['out/demo.mp4']), legacy: false }
    const read = () => readRevision(repo, repo, undefined, outputs)
    const clean = await read()
    write('out/demo.mp4', 'video')
    expect(await read()).toEqual(clean)
    git('add', 'out/demo.mp4')
    expect(await read()).toEqual(clean)
    write('out/title.ts', 'source')
    expect((await read()).fingerprint).not.toBe(clean.fingerprint)
  })

  it('counts deleted files', async () => {
    const clean = await readRevision(repo, scope())
    unlinkSync(path.join(repo, 'remotion/src/Main.tsx'))
    const deleted = await readRevision(repo, scope())
    expect(deleted.dirty).toBe(true)
    expect(deleted.fingerprint).not.toBe(clean.fingerprint)
  })

  it('counts ignored files under public by path, size and modification time, except temp files', async () => {
    write('remotion/.gitignore', 'out/\n**/public/clips/\n*.mp4\n')
    write('remotion/public/camera.mp4', 'take one')
    write('remotion/public/clips/c01.mp4', 'clip')
    git('add', '.')
    git('commit', '-qm', 'ignore media')
    const pub = path.join(repo, 'remotion', 'public')
    const read = () => readRevision(repo, scope(), { dir: pub, skip: [] })
    const clean = await read()
    expect(clean.dirty).toBe(false)
    expect(clean.fingerprint).toMatch(/^v5:/)
    write('remotion/public/clips/.c03.mp4.dfs-pull-0a1b2c3d.part', 'half')
    write('remotion/public/clips/c02.mp4.part', 'half')
    expect((await read()).fingerprint).toBe(clean.fingerprint)
    write('remotion/public/camera.mp4', 'take two')
    utimesSync(path.join(pub, 'camera.mp4'), 1_000_000, 1_000_000)
    const replaced = await read()
    expect(replaced.dirty).toBe(false)
    expect(replaced.fingerprint).not.toBe(clean.fingerprint)
    unlinkSync(path.join(pub, 'clips', 'c01.mp4'))
    const deleted = await read()
    expect(deleted.fingerprint).not.toBe(replaced.fingerprint)
    expect(deleted.fingerprint).not.toBe(clean.fingerprint)
  })

  it('counts ignored media in a HyperFrames project, but not its dependencies, outputs and dot folders', async () => {
    write('hf/.gitignore', 'node_modules\nout\nrenders\n.hyperframes\nassets/video\n')
    write('hf/index.html', '<div></div>')
    write('hf/assets/video/a.mp4', 'one')
    const hf = path.join(repo, 'hf')
    const read = () => readRevision(repo, hf, { dir: hf, skip: ['node_modules', 'out', 'renders'] })
    const clean = await read()
    write('hf/node_modules/gsap/index.js', 'x')
    write('hf/out/demo_r1.mp4', 'video')
    write('hf/renders/x.mp4', 'video')
    write('hf/.hyperframes/state.json', '{}')
    expect((await read()).fingerprint).toBe(clean.fingerprint)
    write('hf/assets/video/a.mp4', 'two, longer')
    expect((await read()).fingerprint).not.toBe(clean.fingerprint)
  })

  it.each(['hf', '.'])('leaves out only what HyperFrames writes for itself (%s)', async (dir) => {
    const at = (file: string) => path.posix.join(dir, file)
    write(at('index.html'), '<div></div>')
    write(at('.hyperframes/history-id'), 'one')
    git('add', '.')
    git('commit', '-qm', 'hf')
    const root = path.join(repo, dir)
    const read = () =>
      readRevision(
        repo,
        root,
        { dir: root, skip: ['node_modules', 'out', 'renders'] },
        undefined,
        HYPERFRAMES_GENERATED,
      )
    const clean = await read()
    expect(clean.dirty).toBe(false)
    write(at('.hyperframes/history-id'), 'two')
    write(at('.hyperframes/video-state.json'), '{}')
    write(at('.hyperframes/video-state.json.bak'), '{}')
    write(at('.hyperframes/history-clock'), '1')
    write(at('.hyperframes/render-outputs.json'), '{}')
    write(at('.hyperframes/artifacts/snapshots/a.png'), 'x')
    expect(await read()).toEqual(clean)
    for (const file of ['studio-motion.json', 'render-variables.json', 'requests/a.json']) {
      write(at(`.hyperframes/${file}`), '{}')
      const moved = await read()
      expect(moved.dirty).toBe(true)
      expect(moved.fingerprint).not.toBe(clean.fingerprint)
      unlinkSync(path.join(root, '.hyperframes', file))
    }
    write(at('index.html'), '<p></p>')
    expect((await read()).fingerprint).not.toBe(clean.fingerprint)
  })

  it('compares only fingerprints counted the same way', () => {
    const recorded = (fingerprint: string | null) => ({ commit: null, dirty: false, fingerprint })
    const now = recorded('v5:aa')
    expect(sameAsRecorded(recorded('v5:aa'), now)).toBe(true)
    expect(sameAsRecorded(recorded('v5:bb'), now)).toBe(false)
    expect(sameAsRecorded(recorded('v4:aa'), now)).toBeNull()
    expect(sameAsRecorded(recorded('v3:aa'), now)).toBeNull()
    expect(sameAsRecorded(recorded('aa'), now)).toBeNull()
    expect(sameAsRecorded(recorded(null), now)).toBeNull()
  })

  it('does not know without git', async () => {
    const plain = mkdtempSync(path.join(tmpdir(), 'dfs-revision-plain-'))
    try {
      expect(await readRevision(plain, plain)).toEqual({
        commit: null,
        dirty: false,
        fingerprint: null,
      })
    } finally {
      rmSync(plain, { recursive: true, force: true })
    }
  })
})

describe('parseStatusPaths', () => {
  it('takes the new path of a rename and skips the old one', () => {
    expect([...parseStatusPaths(' M a.ts\0R  b.ts\0old.ts\0?? c.ts\0')]).toEqual(['a.ts', 'b.ts', 'c.ts'])
  })
})
