import { bilingual } from '@dfs/contracts'

export const stagedNotesAgentText = bilingual({
  zh: {
    intro:
      '负责人在剪辑里看样片，按时间记下了这几条意见，请照着改：先读 skill『做样片』（storyboard-animatic）。没提到的地方不动。',
    composition: (id: unknown) => `合成：${id}`,
    head: (index: unknown, where: unknown, time: unknown, seconds: unknown) =>
      `${index}. ${where}，${time}，${seconds} 秒：`,
    inComposition: (id: unknown) => `（合成 ${id}）`,
    moment: '   停在这一刻，没有点中画面上的哪一处',
    pick: (name: unknown, at: unknown) => `   点中：${name}，代码位置 ${at}`,
    pickNoCode: (name: unknown) => `   点中：${name}，代码位置没认出来`,
    clip: (title: unknown) => `   时间线上的片段：${title}`,
    request: (text: unknown) => `   负责人：${text}`,
    images: (list: unknown) => `附图：${list}；图上的号码是上面第几条，红框是点中的那一处。`,
    image: (image: unknown, note: unknown) => `图 ${image} 是第 ${note} 条`,
    noImages: (list: unknown) => `第 ${list} 条没有附图，用 grab_frames 的 seconds 按上面的秒数截来看。`,
    separator: '，',
    listSeparator: '、',
  },
  en: {
    intro:
      'The user watched the sample in the editor and noted these comments in time order; please make the changes: first read the skill "Build the sample" (storyboard-animatic). Leave everything not mentioned alone.',
    composition: (id: unknown) => `Composition: ${id}`,
    head: (index: unknown, where: unknown, time: unknown, seconds: unknown) =>
      `${index}. ${where}, ${time}, ${seconds} s:`,
    inComposition: (id: unknown) => ` (composition ${id})`,
    moment: '   Stopped at this moment, without picking a spot in the frame',
    pick: (name: unknown, at: unknown) => `   Picked: ${name}, code location ${at}`,
    pickNoCode: (name: unknown) => `   Picked: ${name}, code location not recognized`,
    clip: (title: unknown) => `   Timeline clip: ${title}`,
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
