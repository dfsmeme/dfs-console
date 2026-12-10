import { readdir } from 'node:fs/promises'
import path from 'node:path'
import { copyOf, RenderName } from '@dfs/contracts'
import { RENDER_OUT_DIR } from '../../shared/renders.ts'
import { renderNamesCopy } from '../copy/renders/names.ts'

export function outDirOf(engineDir: string) {
  return path.join(engineDir, RENDER_OUT_DIR)
}

const ROUND_IN_NAME = /_r(\d{1,4})(?=[._-]|$)/g

export function roundsInName(file: string) {
  const stem = file.replace(/\.[^.]+$/, '')
  return [...stem.matchAll(ROUND_IN_NAME)].map((match) => Number(match[1]))
}

export async function roundsInOutDir(outDir: string) {
  const names = await readdir(outDir).catch(() => [] as string[])
  return names.filter((name) => name.toLowerCase().endsWith('.mp4')).flatMap(roundsInName)
}

export function nextRoundOf(doneRounds: readonly number[], fileRounds: readonly number[]) {
  return Math.max(0, ...doneRounds, ...fileRounds) + 1
}

export function slugOf(repoDir: string) {
  const dir = path.basename(repoDir)
  const slug = dir
    .replace(/^\d+_/, '')
    .replace(/[^A-Za-z0-9_.-]+/g, '_')
    .replace(/^[^A-Za-z0-9]+/, '')
  return slug || 'video'
}

export function defaultNameOf(repoDir: string, round: number) {
  return `${slugOf(repoDir)}_r${round}`
}

export function checkName(name: string): string | null {
  const parsed = RenderName.safeParse(name)
  if (parsed.success) return null
  if (!name) return copyOf(renderNamesCopy).needName
  if (name.toLowerCase().endsWith('.mp4')) return copyOf(renderNamesCopy).noMp4
  return copyOf(renderNamesCopy).badName
}

export function outFileOf(outDir: string, name: string) {
  return path.join(outDir, `${name}.mp4`)
}

export function partFileOf(out: string) {
  return path.join(path.dirname(out), `.${path.basename(out, '.mp4')}.part.mp4`)
}
