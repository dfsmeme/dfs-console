import { cp, rename, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { copyOf } from '@dfs/contracts'
import { jianyingCopy } from '../copy/jianying.ts'
import { pathPresent } from '../pull.ts'
import { JianyingProblem } from './build.ts'

const DRAFTS = ['User Data', 'Projects', 'com.lveditor.draft']

export async function localDraftRoot(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  home = homedir(),
): Promise<string | null> {
  const base =
    platform === 'win32'
      ? env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'JianyingPro')
      : platform === 'darwin'
        ? path.join(home, 'Movies', 'JianyingPro')
        : null
  if (!base) return null
  const root = path.join(base, ...DRAFTS)
  return stat(root).then(
    (info) => (info.isDirectory() ? root : null),
    () => null,
  )
}

export async function freeName(root: string | null, name: string) {
  for (let index = 1; ; index += 1) {
    const candidate = index === 1 ? name : `${name} (${index})`
    if (!root || !(await pathPresent(path.join(root, candidate)))) return candidate
  }
}

export async function moveDraft(stage: string, root: string, name: string) {
  const target = path.join(root, name)
  if (await pathPresent(target)) throw new JianyingProblem(copyOf(jianyingCopy).taken(name))
  try {
    await rename(stage, target)
    return
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
  }
  const part = path.join(root, `.${name}.dfs-part`)
  try {
    await rm(part, { recursive: true, force: true })
    await cp(stage, part, { recursive: true, errorOnExist: true, force: false })
    if (await pathPresent(target)) throw new JianyingProblem(copyOf(jianyingCopy).taken(name))
    await rename(part, target)
  } catch (error) {
    await rm(part, { recursive: true, force: true }).catch(() => {})
    throw error
  }
  await rm(stage, { recursive: true, force: true })
}
