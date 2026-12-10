import { bilingual } from '@dfs/contracts'

export const effectSiteAgentText = bilingual({
  zh: {
    draft: '整理中的草稿',
    version: (version: unknown) => `第 ${version} 版`,
    current: '当前版本',
    context: (name: unknown, id: unknown, which: unknown) =>
      `[这是效果库里效果「${name}」（${id}，${which}）在试做台上的演示，不是项目里的画面]`,
    codeHint:
      '代码在这条效果的 effect/ 目录里：改的话用整理效果的工具（write_effect_file 等）改这条效果，不改项目里的文件。',
  },
  en: {
    draft: 'draft being curated',
    version: (version: unknown) => `version ${version}`,
    current: 'current version',
    context: (name: unknown, id: unknown, which: unknown) =>
      `[This is the demo of effect "${name}" (${id}, ${which}) from the effect library on the test bench, not footage from the project]`,
    codeHint:
      'The code is in this effect’s effect/ folder: to change it, use the effect curation tools (write_effect_file and so on) on this effect, not the project’s files.',
  },
})
