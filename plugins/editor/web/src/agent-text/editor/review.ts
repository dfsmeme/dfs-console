import { bilingual } from '@dfs/contracts'

export const reviewAgentText = bilingual({
  zh: {
    motions: '镜头和动效',
    sample: '样片',
    seconds: (at: string) => `${at} 秒`,
    missing: '未附图，用 grab_frames 的 seconds 按本条秒数截取。',
    intro:
      '负责人在剪辑里看样片，按时间记下了这几条意见，请照着改：先读 skill『做样片』（shotlist-animatic）。没提到的地方不动。',
    composition: (id: unknown) => `合成：${id}`,
    moment: '   停在这一刻，没有点中画面上的哪一处',
    pick: (name: unknown, at: unknown) => `   点中：${name}，代码位置 ${at}`,
    pickNoCode: (name: unknown) => `   点中：${name}，代码位置没认出来`,
    clip: (title: unknown) => `   时间线上的片段：${title}`,
    motion: (id: unknown, range: unknown) => `   动效 ${id}（${range}）`,
    motionText: (text: unknown) => `   全文：「${text}」`,
    effect: (name: unknown, id: unknown) => `   参照效果《${name}》（效果 ID ${id}）`,
    effectIntro:
      '点名了参照效果的，先照 skill『参照效果』（effect-reference）用 get_effect 读那条效果，再把它挂到这条动效上（镜头表 update_motion 的 effect）。',
  },
  en: {
    motions: 'Shots and motions',
    sample: 'Sample',
    seconds: (at: string) => `${at} s`,
    missing: 'No image attached. Use grab_frames with seconds at this time.',
    intro:
      'The user watched the sample in the editor and noted these comments in time order; please make the changes: first read the skill "Build the sample" (shotlist-animatic). Leave everything not mentioned alone.',
    composition: (id: unknown) => `Composition: ${id}`,
    moment: '   Stopped at this moment, without picking a spot in the frame',
    pick: (name: unknown, at: unknown) => `   Picked: ${name}, code location ${at}`,
    pickNoCode: (name: unknown) => `   Picked: ${name}, code location not recognized`,
    clip: (title: unknown) => `   Timeline clip: ${title}`,
    motion: (id: unknown, range: unknown) => `   Motion ${id} (${range})`,
    motionText: (text: unknown) => `   Full text: "${text}"`,
    effect: (name: unknown, id: unknown) => `   Reference effect "${name}" (effect ID ${id})`,
    effectIntro:
      ' Where a reference effect is named, first read that effect with get_effect as in the skill "Reference an effect" (effect-reference), then attach it to that motion (the effect of the shot list\'s update_motion).',
  },
})
