import { bilingual } from '@dfs/contracts'

export const referAgentText = bilingual({
  zh: {
    styleIntro: (name: unknown) => `风格库里的风格「${name}」`,
    styleId: (id: unknown) => `- 风格 ID：${id}`,
    lookLine: (look: unknown) => `- 长相：${look}`,
    styleTool: '要看用法和素材用 get_style，按风格 ID 来',
    effectIntro: (name: unknown) => `效果库里的效果「${name}」`,
    effectId: (id: unknown) => `- 效果 ID：${id}`,
    summaryLine: (summary: unknown) => `- 说明：${summary}`,
    effectTool: '要看描述和代码用 get_effect，按效果 ID 来',
  },
  en: {
    styleIntro: (name: unknown) => `Style "${name}" from the style library`,
    styleId: (id: unknown) => `- Style ID: ${id}`,
    lookLine: (look: unknown) => `- Look: ${look}`,
    styleTool: 'Use get_style for the usage and materials, by style ID',
    effectIntro: (name: unknown) => `Effect "${name}" from the effect library`,
    effectId: (id: unknown) => `- Effect ID: ${id}`,
    summaryLine: (summary: unknown) => `- Summary: ${summary}`,
    effectTool: 'Use get_effect for the description and code, by effect ID',
  },
})
