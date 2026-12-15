import { bilingual } from '@dfs/contracts'

export const versionHintCopy = bilingual({
  zh: {
    maybeMismatch: (project: string | number | null | undefined) => `可能是 Remotion 版本不一致：${project}`,
    versions: (project: string | null, editor: string) => `项目 ${project ?? '未知'} · 剪辑 ${editor}`,
  },
  en: {
    maybeMismatch: (project: string | number | null | undefined) => `Maybe a Remotion version mismatch: ${project}`,
    versions: (project: string | null, editor: string) => `Project ${project ?? 'unknown'} · Editor ${editor}`,
  },
})
