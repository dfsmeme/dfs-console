import { bilingual } from '@dfs/contracts'

export const commentsAgentText = bilingual({
  zh: {
    heading: '镜头和动效',
    intro:
      '负责人看着镜头表提了这几条意见，请照着改：改镜头、关键帧和动效照 skill『做设计』（shotlist-design）。没提到的地方不动。',
    effectIntro:
      '点名了参照效果的，先照 skill『参照效果』（effect-reference）用 get_effect 读那条效果，再把它挂到这条动效上（update_motion 的 effect）。',
    effect: (name: unknown, id: unknown) => `参照效果《${name}》（效果 ID ${id}）`,
    spotText: (text: unknown) => `，文字「${text}」`,
    spot: (name: unknown, tag: unknown, text: unknown) => `${name}（${tag}${text}）`,
    voice: (text: unknown) => `对着口播「${text}」`,
    noVoice: (seconds: unknown) => `没有口播，${seconds} 秒`,
    panels: (list: unknown) => `在第 ${list} 个分镜`,
    keyframe: '有关键帧',
    noKeyframe: '暂无关键帧',
    motions: (list: unknown) => `盖住它的动效 ${list}`,
    part: '；',
    onFrame: (spot: unknown) => `，关键帧上的 ${spot}`,
    shotHead: (number: unknown, id: unknown, where: unknown) => `第 ${number} 个镜头（镜头 ID ${id}）${where}`,
    motionHead: (id: unknown, range: unknown) => `动效 ${id}（${range}）`,
    motionNow: (text: unknown, effect: unknown) => `「${text}」${effect}`,
    attached: (name: unknown, id: unknown) => `，挂着效果《${name}》（效果 ID ${id}）`,
    span: (from: unknown, to: unknown) => (from === to ? `第 ${from} 个镜头` : `第 ${from}–${to} 个镜头`),
    spanLost: '范围对不上',
    groupItem: (head: unknown, now: unknown) => `   ${head}现在：${now}`,
    noImages: (list: unknown) => `镜头 ${list} 的关键帧没有附图，用 look_at_keyframes 看。`,
    list: '、',
  },
  en: {
    heading: 'Shots and motions',
    intro:
      'The user looked at the shot list and left these comments; please make the changes: for shots, keyframes and motions follow the skill "Design shots" (shotlist-design). Leave everything not mentioned alone.',
    effectIntro:
      'Where a reference effect is named, first read that effect with get_effect as in the skill "Reference an effect" (effect-reference), then attach it to that motion (the effect of update_motion).',
    effect: (name: unknown, id: unknown) => `reference effect "${name}" (effect ID ${id})`,
    spotText: (text: unknown) => `, text "${text}"`,
    spot: (name: unknown, tag: unknown, text: unknown) => `${name} (${tag}${text})`,
    voice: (text: unknown) => `voiceover "${text}"`,
    noVoice: (seconds: unknown) => `no voiceover, ${seconds} s`,
    panels: (list: unknown) => `in panel ${list}`,
    keyframe: 'has a keyframe',
    noKeyframe: 'no keyframe yet',
    motions: (list: unknown) => `motions covering it: ${list}`,
    part: '; ',
    onFrame: (spot: unknown) => `, ${spot} on the keyframe`,
    shotHead: (number: unknown, id: unknown, where: unknown) => `shot ${number} (shot ID ${id})${where}`,
    motionHead: (id: unknown, range: unknown) => `motion ${id} (${range})`,
    motionNow: (text: unknown, effect: unknown) => `"${text}"${effect}`,
    attached: (name: unknown, id: unknown) => `, with effect "${name}" attached (effect ID ${id})`,
    span: (from: unknown, to: unknown) => (from === to ? `shot ${from}` : `shots ${from}–${to}`),
    spanLost: 'range no longer fits',
    groupItem: (head: unknown, now: unknown) => `   ${head}, now: ${now}`,
    noImages: (list: unknown) =>
      `Keyframes of shots ${list} have no attached image; look at them with look_at_keyframes.`,
    list: ', ',
  },
})
