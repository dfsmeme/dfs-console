import { bilingual } from '@dfs/contracts'

export const actionsAgentText = bilingual({
  zh: {
    soundInVideo: '视频里的声音',
    video: '视频',
    audio: '音频',
    intro: (context: unknown) => `剪辑时间线上选中的这段${context}：`,
    fileIn: (filesIn: unknown, path: unknown) => `- 文件：${filesIn} 里的 ${path}`,
    inManifest: (manifest: unknown) => `素材清单 ${manifest} 里`,
    inManifestAny: '素材清单里',
    assetLine: (id: unknown, id2: unknown, where: unknown, path: unknown) =>
      `- 素材库：素材「${id}」（素材 ID ${id2}），${where}放在 ${path}；换文件按素材 ID 来（add_asset）`,
    outer: (outerAt: unknown) => `，外层的 <Sequence> 在 ${outerAt}`,
    codeAt: (at: unknown, outer: unknown) => `- 代码位置：${at}${outer}`,
    codeUnknown: '- 代码位置：没认出来，按文件名在代码里找',
    occurrence: (total: unknown, index: unknown) =>
      `- 这一行在片子里挂了 ${total} 次，这是第 ${index} 次（多半在循环或公用的组件里，文件和起止可能来自传给它的数据）`,
    inVideo: (fps: unknown, fps2: unknown, from: unknown, value: unknown, fps3: unknown) =>
      `- 在片子里：${fps} – ${fps2} 秒（第 ${from}–${value} 帧，共 ${fps3} 秒）`,
    panels: (panels: unknown) => `- 所在的分镜：${panels}`,
    loops: (loops: unknown) => `，循环 ${loops} 次`,
    hold: (value: unknown) => `（放到文件结尾），之后定格 ${value} 秒（停在文件最后一帧）`,
    fileRange: (value: unknown, value2: unknown, hold: unknown, loops: unknown) =>
      `- 用的是文件的 ${value} – ${value2} 秒${hold}${loops}`,
    otherOccurrences: (value: unknown) => `同一行挂上的另外 ${value} 次不动`,
    otherRefs: (others: unknown) => `同一个文件在片子里的另外 ${others} 处引用不动`,
    onlyHereNotes: (value: unknown) => `负责人没说别处的，只改这一处，${value}`,
    onlyHere: '负责人没说别处的，只改这一处',
    handoffIntro: '[负责人在剪辑的时间线上选中了这一块，写了要怎么改，见负责人的话]',
    assetHint:
      '- 要换素材时：负责人写了名字就用 find_assets 在素材库里找，一起发来素材卡片的用卡片上的素材 ID，再用 add_asset 加进工程',
  },
  en: {
    soundInVideo: 'sound in a video',
    video: 'video',
    audio: 'audio',
    intro: (context: unknown) => `This ${context} selected on the editor timeline:`,
    fileIn: (filesIn: unknown, path: unknown) => `- File: ${path} in ${filesIn}`,
    inManifest: (manifest: unknown) => `in the asset manifest ${manifest} `,
    inManifestAny: 'in the asset manifest ',
    assetLine: (id: unknown, id2: unknown, where: unknown, path: unknown) =>
      `- Asset library: asset "${id}" (asset ID ${id2}), placed ${where}at ${path}; to swap the file, go by asset ID (add_asset)`,
    outer: (outerAt: unknown) => `, the outer <Sequence> is at ${outerAt}`,
    codeAt: (at: unknown, outer: unknown) => `- Code location: ${at}${outer}`,
    codeUnknown: '- Code location: not recognized, search the code by file name',
    occurrence: (total: unknown, index: unknown) =>
      `- This line is mounted ${total} times in the video, this is occurrence ${index} (probably in a loop or a shared component; the file and range may come from data passed to it)`,
    inVideo: (fps: unknown, fps2: unknown, from: unknown, value: unknown, fps3: unknown) =>
      `- In the video: ${fps} – ${fps2} s (frames ${from}–${value}, ${fps3} s)`,
    panels: (panels: unknown) => `- Storyboard panels: ${panels}`,
    loops: (loops: unknown) => `, looped ${loops} times`,
    hold: (value: unknown) => ` (played to the end of the file), then held for ${value} s (on the file's last frame)`,
    fileRange: (value: unknown, value2: unknown, hold: unknown, loops: unknown) =>
      `- Uses ${value} – ${value2} s of the file${hold}${loops}`,
    otherOccurrences: (value: unknown) => `leave the other ${value} occurrences of the same line alone`,
    otherRefs: (others: unknown) => `leave the other ${others} references to the same file in the video alone`,
    onlyHereNotes: (value: unknown) => `The user didn't mention other places, change only this one; ${value}`,
    onlyHere: "The user didn't mention other places, change only this one",
    handoffIntro:
      '[The user selected this block on the editor timeline and wrote how to change it; see the user’s words]',
    assetHint:
      '- To swap an asset: if the user gave a name, find it in the asset library with find_assets; if asset cards came along, use the asset IDs on the cards; then add it to the engine with add_asset',
  },
})
