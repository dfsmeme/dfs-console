import { bilingual } from '@dfs/contracts'

export const stagedNotesAgentText = bilingual({
  zh: {
    intro:
      '负责人在剪辑里看样片，按时间记下了这几条意见，请照着改：先读 skill『做样片』（shotlist-animatic）。没提到的地方不动。',
    composition: (id: unknown) => `合成：${id}`,
    head: (index: unknown, where: unknown, time: unknown, seconds: unknown) =>
      `${index}. ${where}，${time}，${seconds} 秒：`,
    inComposition: (id: unknown) => `（合成 ${id}）`,
    moment: '   停在这一刻，没有点中画面上的哪一处',
    pick: (name: unknown, at: unknown) => `   点中：${name}，代码位置 ${at}`,
    pickNoCode: (name: unknown) => `   点中：${name}，代码位置没认出来`,
    clip: (title: unknown) => `   时间线上的片段：${title}`,
    motion: (id: unknown, range: unknown) => `   动效 ${id}（${range}）`,
    motionText: (text: unknown) => `   全文：「${text}」`,
    effect: (name: unknown, id: unknown) => `   参照效果《${name}》（效果 ID ${id}）`,
    effectIntro:
      '点名了参照效果的，先照 skill『参照效果』（effect-reference）用 get_effect 读那条效果，再把它挂到这条动效上（镜头表 update_motion 的 effect）。',
    request: (text: unknown) => `   负责人：${text}`,
    images: (list: unknown) => `附图：${list}；图上的号码是上面第几条，红框是点中的那一处。`,
    image: (image: unknown, note: unknown) => `图 ${image} 是第 ${note} 条`,
    noImages: (list: unknown) => `第 ${list} 条没有附图，用 grab_frames 的 seconds 按上面的秒数截来看。`,
    separator: '，',
    listSeparator: '、',
  },
  en: {
    intro:
      'The user watched the sample in the editor and noted these comments in time order; please make the changes: first read the skill "Build the sample" (shotlist-animatic). Leave everything not mentioned alone.',
    composition: (id: unknown) => `Composition: ${id}`,
    head: (index: unknown, where: unknown, time: unknown, seconds: unknown) =>
      `${index}. ${where}, ${time}, ${seconds} s:`,
    inComposition: (id: unknown) => ` (composition ${id})`,
    moment: '   Stopped at this moment, without picking a spot in the frame',
    pick: (name: unknown, at: unknown) => `   Picked: ${name}, code location ${at}`,
    pickNoCode: (name: unknown) => `   Picked: ${name}, code location not recognized`,
    clip: (title: unknown) => `   Timeline clip: ${title}`,
    motion: (id: unknown, range: unknown) => `   Motion ${id} (${range})`,
    motionText: (text: unknown) => `   Full text: "${text}"`,
    effect: (name: unknown, id: unknown) => `   Reference effect "${name}" (effect ID ${id})`,
    effectIntro:
      ' Where a reference effect is named, first read that effect with get_effect as in the skill "Reference an effect" (effect-reference), then attach it to that motion (the effect of the shot list\'s update_motion).',
    request: (text: unknown) => `   User: ${text}`,
    images: (list: unknown) =>
      `Attached images: ${list}; the number on each image is the item above, the red box is the picked spot.`,
    image: (image: unknown, note: unknown) => `image ${image} is item ${note}`,
    noImages: (list: unknown) =>
      `Items ${list} have no attached image; capture them with grab_frames using seconds at the times above.`,
    separator: ', ',
    listSeparator: ', ',
  },
})
