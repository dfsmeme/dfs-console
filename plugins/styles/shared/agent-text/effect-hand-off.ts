import { bilingual } from '@dfs/contracts'

export const effectHandOffAgentText = bilingual({
  zh: {
    skill: '照 skill『整理效果』（effect-curate）',
    resume: '- 接着上次没整理完的：暂存的都还在，先用 get_effect_draft 看整理到哪了',
    newTitle: (name: unknown) => `整理效果「${name}」：新收的效果`,
    linksLine: (links: string[]) => `- 链接：${links.join('、')}`,
    idLine: (id: unknown) => `- 效果 ID：${id}`,
    originLine: (origin: unknown) => `- 来源：${origin}`,
    originalsLine: (originalsCount: unknown, bytes: unknown) => `- 原件：${originalsCount} 个文件，${bytes}`,
    newAsk: (EFFECT_SKILL: unknown) =>
      `请${EFFECT_SKILL}：用 get_effect_draft 看原件和链接，读懂看中的是什么，写成描述，在试做台上照描述做出来，用 grab_effect_frames 自己看过，再告诉负责人在剪辑里看演示；负责人满意了用 finish_effect 存下。看不到的（要登录、付费）不绕，写明看不到什么、请负责人贴进来`,
    reviseTitle: (name: unknown, base: unknown) => `整理效果「${name}」：调整（照第 ${base} 版）`,
    reviseAsk: (EFFECT_SKILL: unknown) =>
      `请${EFFECT_SKILL}的「调整」：用 get_effect_draft 看现在的描述和代码，等负责人说怎么调，改描述和代码、自己看过，负责人满意了用 finish_effect 存成新的一版`,
  },
  en: {
    skill: 'the skill "Curate an effect" (effect-curate)',
    resume:
      '- Continuing an unfinished curation: everything held is still there; first see how far it got with get_effect_draft',
    newTitle: (name: unknown) => `Curate effect "${name}": newly collected`,
    linksLine: (links: string[]) => `- Links: ${links.join(', ')}`,
    idLine: (id: unknown) => `- Effect ID: ${id}`,
    originLine: (origin: unknown) => `- Source: ${origin}`,
    originalsLine: (originalsCount: unknown, bytes: unknown) => `- Originals: ${originalsCount} files, ${bytes}`,
    newAsk: (EFFECT_SKILL: unknown) =>
      `Please follow ${EFFECT_SKILL}: look at the originals and links with get_effect_draft, work out what the user liked about it, write it up as a description, build it on the test bench from the description, check it yourself with grab_effect_frames, then tell the user to watch the demo in the editor; once the user is happy, save it with finish_effect. Don't work around what you can't see (logins, paywalls): say what you can't see and ask the user to paste it in`,
    reviseTitle: (name: unknown, base: unknown) => `Curate effect "${name}": adjust (from version ${base})`,
    reviseAsk: (EFFECT_SKILL: unknown) =>
      `Please follow "Adjusting" in ${EFFECT_SKILL}: look at the current description and code with get_effect_draft, wait for the user to say how to adjust it, change the description and code and check it yourself; once the user is happy, save it as a new version with finish_effect`,
  },
})
