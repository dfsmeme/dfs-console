import { bilingual } from '@dfs/contracts'

export const pageAgentText = bilingual({
  zh: {
    design: (list: unknown, ids: unknown) =>
      `请照 skill『做设计』（shotlist-design）重画第 ${list} 个镜头的关键帧（镜头 ID ${ids}）。先用 get_shots 读这几个镜头和盖住它们的动效，画完看一眼关键帧。`,
    designAll:
      '请照 skill『做设计』（shotlist-design）给整份分镜表设计镜头：先用 get_shot_list 读分镜表的口播和现在的镜头，按整片的口播切镜头、画关键帧、写每处接缝的动效。',
    fillIntro:
      '镜头表上有这些对不上或没盖住的地方，请照 skill『做设计』（shotlist-design）补齐：口播要落进镜头，镜头对着的句子要连续、先后对，每处接缝要有只挂这两个镜头的动效。补完用 get_shot_list 再查一遍。',
    uncovered: (list: unknown) => `没落进任何镜头的口播：${list}`,
    line: (panel: unknown, text: unknown, id: unknown) => `第 ${panel} 条的「${text}」（句 ID ${id}）`,
    lost: (number: unknown, id: unknown) => `第 ${number} 个镜头（镜头 ID ${id}）对着的句子删了`,
    gap: (number: unknown, id: unknown) => `第 ${number} 个镜头（镜头 ID ${id}）对着的句子不再连续`,
    order: (number: unknown, id: unknown) => `第 ${number} 个镜头（镜头 ID ${id}）对着的句子先后颠倒`,
    seam: (from: unknown, to: unknown) => `第 ${from}、${to} 个镜头之间的接缝没有只挂这两个镜头的动效`,
    spanLost: (id: unknown) => `动效 ${id} 的范围对不上（起止镜头删了或先后颠倒）`,
    untimed: (number: unknown, id: unknown) => `第 ${number} 个镜头（${id}）没有口播也没写秒数，写上 seconds`,
    item: (text: unknown) => `- ${text}`,
    list: '；',
    refShot: (number: unknown) => `镜头表的第 ${number} 个镜头`,
    refId: (id: unknown) => `镜头 ID：${id}`,
    refVoice: (text: unknown) => `口播：${text}`,
    refTool: '要看详情用镜头表的 get_shots。',
  },
  en: {
    design: (list: unknown, ids: unknown) =>
      `Please redraw the keyframes of shots ${list} (shot IDs ${ids}) following the skill "Design shots" (shotlist-design). First read these shots and the motions covering them with get_shots, and look at the keyframes when done.`,
    designAll:
      'Please design shots for the whole storyboard following the skill "Design shots" (shotlist-design): first read the storyboard voiceover and the current shots with get_shot_list, then cut shots along the whole voiceover, draw keyframes and write a motion for every seam.',
    fillIntro:
      'The shot list has these mismatches and gaps; please fix them following the skill "Design shots" (shotlist-design): every line belongs in a shot, a shot\'s lines must be consecutive and in order, and every seam needs a motion spanning just its two shots. Check again with get_shot_list when done.',
    uncovered: (list: unknown) => `Lines in no shot: ${list}`,
    line: (panel: unknown, text: unknown, id: unknown) => `"${text}" in panel ${panel} (line ID ${id})`,
    lost: (number: unknown, id: unknown) => `Lines of shot ${number} (shot ID ${id}) were deleted`,
    gap: (number: unknown, id: unknown) => `Lines of shot ${number} (shot ID ${id}) are no longer consecutive`,
    order: (number: unknown, id: unknown) => `Lines of shot ${number} (shot ID ${id}) are out of order`,
    seam: (from: unknown, to: unknown) => `No motion spans just shots ${from} and ${to} at their seam`,
    spanLost: (id: unknown) =>
      `The range of motion ${id} no longer fits (its first or last shot was deleted or they're out of order)`,
    untimed: (number: unknown, id: unknown) => `Shot ${number} (${id}) has no voiceover and no seconds; set seconds`,
    item: (text: unknown) => `- ${text}`,
    list: '; ',
    refShot: (number: unknown) => `Shot ${number} in the shot list`,
    refId: (id: unknown) => `Shot ID: ${id}`,
    refVoice: (text: unknown) => `Voiceover: ${text}`,
    refTool: 'Read the details with the shot list tool get_shots.',
  },
})
