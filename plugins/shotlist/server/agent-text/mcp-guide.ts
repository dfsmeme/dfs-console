import { bilingual } from '@dfs/contracts'

export const guideText = bilingual({
  zh: {
    mcpInstructions:
      '镜头表插件：读写这个项目的镜头表。数据模型见开头『镜头表数据模型』，各工具做什么见工具说明；口播句和分镜在分镜表里，镜头表向它取。',
    keyframeFormat: `关键帧：一段 HTML，画这个镜头停住时的样子；画之前先读 skill『做设计』（shotlist-design），怎么排照它的「画面怎么排」。
- 画布是成片的画幅（get_shot_list 的 size，默认 1080×1920），绝对定位，单位 px。写片段，不写 html、head、body；样式写 style 属性或一个 <style>。
- 脚本、事件属性、外链、@import、data: 地址、动画和过渡会被去掉；怎么动、怎么接写在动效里。
- 素材写在 <img src> 或 CSS 的 url() 里：asset:<素材 ID>（素材库）、project:<项目里的路径>、material:<分镜表里配图素材的 id>（只用分镜表里挂了的；还没关联文件的也这样占位，关联上就换成真的）。视频后面加 #t=秒，是那一秒的定格，也用 <img>。字体用 @font-face 引 project: 的文件。
- data-name 是能单独改的一处（字、卡片、图）的名字，按画面里的东西写，如"洞察报告底卡"，不带序号和位置；相邻两个镜头里名字相同的就是同一样东西接下去了（接力）。
- 带 data-caption 的空元素是字幕占位：写明位置和大小（left、top、width、height），字号、底条照样写样式；画面稿里它显示成一个写着"字幕"的条。`,
  },
  en: {
    mcpInstructions:
      'Shot list plugin: reads and writes this project\'s shot list. See "Shot list data model" at the top for the model, and each tool\'s description for what it does; voiceover lines and panels live in the storyboard, and the shot list reads them from there.',
    keyframeFormat: `Keyframe: a piece of HTML showing this shot when it holds still; before drawing, read the skill "Design shots" (shotlist-design) and lay it out as its "Layout" says.
- The canvas is the video's size (size in get_shot_list, default 1080×1920), absolutely positioned, in px. Write a fragment, no html, head or body; put styles in style attributes or one <style>.
- Scripts, event attributes, external links, @import, data: URLs, animations and transitions are removed; how things move and join goes in motions.
- Put materials in <img src> or CSS url(): asset:<asset ID> (asset library), project:<path in the project>, material:<id of a storyboard material> (only those attached in the storyboard; also as a placeholder while no file is linked yet; once linked, the real one shows). For a video add #t=seconds for a still of that second, also as <img>. Use @font-face pointing at project: files for fonts.
- data-name names one part that can be changed on its own (text, a card, an image), after the thing it shows, like "insight report base card", without numbers or positions; parts with the same name in neighbouring shots are the same thing carried on (a relay).
- An empty element with data-caption is a caption placeholder: give its position and size (left, top, width, height), and style the font size and backing bar as usual; in the keyframe it shows as a bar reading "caption".`,
  },
})
