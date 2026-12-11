import { bilingual } from '@dfs/contracts'

export const guideText = bilingual({
  zh: {
    mcpInstructions:
      '分镜插件：读写这个项目的分镜表。数据模型和规矩见开头『分镜数据模型』『主风格和底线』，各工具做什么见工具说明。',
    baseline: [
      '口播只从文案原样取',
      '画幅照分镜表',
      '竖屏平台界面盖住的地方不放要看的内容',
      '样片整片一条时间线带镜头标记',
      '品牌风格',
    ],
    mainUsage: '照『主风格和底线』读主风格这一步的一节，按必守、倾向、参考三级用',
    freedom: {
      strict: '自由度：照风格，倾向也按必守做',
      balanced: '自由度：平衡，必守要守，倾向默认照做、这一条的画面描述或负责人要别的时让',
      free: '自由度：放开，只守必守，倾向也只当参考',
    },
    noMain: '整份还没有主风格：照『主风格和底线』的「挑风格」先问负责人',
    mainDeclined: '负责人说过不用主风格：照 skill 里通用的规矩做，不再问',
    mainChanged:
      '换了主风格：已拆的粗分镜不自动重拆；照 skill『拆粗分镜』（storyboard-rough）的「风格」，回复里写明哪几条可能要照新风格重拆',
    brandLayer: '品牌风格：照『主风格和底线』守其必守，总述用风格插件的 get_usage 读（section overview）',
    lookLayer: '另挂的：只用它的长相',
    uncovered: '这几句还没落在哪个镜头上：照 skill『做设计』（storyboard-design）的「拆镜头」放进一个镜头',
    seeExamples:
      '这一层的「长相」挂着示例：照 skill『做设计』（storyboard-design）的「风格」，画关键帧前用风格插件的 get_usage 读它的长相（section look）、view_example 看示例',
    noStyle: '这一条没有风格：照『主风格和底线』的「挑风格」',
    lookAgain: '照 skill『做设计』（storyboard-design）的「自查」一条条查，有一张不合格就改好再看。',
    drawnNext: '画了关键帧：照 skill『做设计』（storyboard-design）的「自查」用 look_at_keyframes 自查',
    keyframeFormat: `关键帧：一段 HTML，画这个镜头停住时的样子；画之前先读 skill『做设计』（storyboard-design），怎么排照它的「画面怎么排」。
- 画布是成片的画幅（get_storyboard 的 size，默认 1080×1920），绝对定位，单位 px。写片段，不写 html、head、body；样式写 style 属性或一个 <style>。
- 脚本、事件属性、外链、@import、data: 地址、动画和过渡会被去掉；怎么动写在 motion，怎么接写在 transition。
- 素材写在 <img src> 或 CSS 的 url() 里：asset:<素材 ID>（素材库）、project:<项目里的路径>、material:<这条粗分镜关联素材的 id>（还没有的素材也这样占位，关联上就换成真的）。视频后面加 #t=秒，是那一秒的定格，也用 <img>。字体用 @font-face 引 project: 的文件。
- data-name 是能单独改的一处（字、卡片、图）的名字，写人看得懂的，如"左栏大字"；两个镜头里名字相同的是同一样东西。
- 带 data-caption 的空元素是字幕占位：写明位置和大小（left、top、width、height），字号、底条照样写样式；画面稿里它显示成一个写着"字幕"的条。`,
    inherited: (project: string | null, styleName: string | null) => {
      const from = project ? `上个项目《${project}》` : '上个项目'
      const what = styleName ? `主风格《${styleName}》` : '"不用主风格"'
      const say = styleName
        ? `沿用上个项目的主风格《${styleName}》，要换在分镜表的『整份』里换`
        : '沿用上个项目的设置：不用主风格，要换在分镜表的『整份』里换'
      return `${what}沿用自${from}，负责人还没在整份里确认：照『主风格和底线』的「挑风格」，要写的那一句是："${say}"`
    },
  },
  en: {
    mcpInstructions:
      'Storyboard plugin: reads and writes this project\'s storyboard. See "Storyboard data model" and "Main style and hard rules" at the top for the model and rules, and each tool\'s description for what it does.',
    baseline: [
      'voiceover only taken word for word from the script',
      'size as in the storyboard',
      'nothing that must be seen where portrait platform UI covers it',
      'the whole sample on one timeline with shot markers',
      'brand styles',
    ],
    mainUsage:
      'read the main style section for this step, as in "Main style and hard rules", and use it by its three tiers: must, prefer, reference',
    freedom: {
      strict: 'Freedom: by the style; treat prefer as must too',
      balanced:
        "Freedom: balanced; keep the musts, follow prefer by default, and give way when this panel's visual description or the user asks for something else",
      free: 'Freedom: free; keep only the musts and treat prefer as reference too',
    },
    noMain:
      'The storyboard has no main style yet: ask the user first, as in "Picking a style" under "Main style and hard rules"',
    mainDeclined: "The user said not to use a main style: follow the skill's general rules and don't ask again",
    mainChanged:
      'The main style changed: panels already split are not split again automatically; follow "Style" in the skill "Split into panels" (storyboard-rough) and say in your reply which panels may need splitting again for the new style',
    brandLayer:
      'Brand style: keep its musts as in "Main style and hard rules"; read the overview with the styles plugin\'s get_usage (section overview)',
    lookLayer: 'Hung extra: only its look is used',
    uncovered:
      'These sentences aren\'t in any shot yet: put them in a shot as in "Splitting into shots" in the skill "Design shots" (storyboard-design)',
    seeExamples:
      'This layer\'s look has examples attached: as in "Style" in the skill "Design shots" (storyboard-design), before drawing keyframes read its look with the styles plugin’s get_usage (section look) and look at the examples with view_example',
    noStyle: 'This panel has no style: see "Picking a style" under "Main style and hard rules"',
    lookAgain:
      'Go through "Self-check" in the skill "Design shots" (storyboard-design) item by item; if any frame fails, fix it and look again.',
    drawnNext:
      'Keyframes drawn: check them with look_at_keyframes as in "Self-check" in the skill "Design shots" (storyboard-design)',
    keyframeFormat: `Keyframe: a piece of HTML showing this shot when it holds still; before drawing, read the skill "Design shots" (storyboard-design) and lay it out as its "Layout" says.
- The canvas is the video's size (size in get_storyboard, default 1080×1920), absolutely positioned, in px. Write a fragment, no html, head or body; put styles in style attributes or one <style>.
- Scripts, event attributes, external links, @import, data: URLs, animations and transitions are removed; motion goes in motion and the join goes in transition.
- Put materials in <img src> or CSS url(): asset:<asset ID> (asset library), project:<path in the project>, material:<id of a material linked to this panel> (also as a placeholder for materials that don't exist yet; once linked, the real one shows). For a video add #t=seconds for a still of that second, also as <img>. Use @font-face pointing at project: files for fonts.
- data-name names one part that can be changed on its own (text, a card, an image); make it readable, like "left column headline"; parts with the same name in two shots are the same thing.
- An empty element with data-caption is a caption placeholder: give its position and size (left, top, width, height), and style the font size and backing bar as usual; in the keyframe it shows as a bar reading "caption".`,
    inherited: (project: string | null, styleName: string | null) => {
      const from = project ? `the previous project "${project}"` : 'the previous project'
      const what = styleName ? `The main style "${styleName}"` : '"No main style"'
      const say = styleName
        ? `Keeping the previous project's main style "${styleName}"; to change it, change it under "Whole storyboard" on the storyboard`
        : 'Keeping the previous project\'s setting: no main style; to change it, change it under "Whole storyboard" on the storyboard'
      return `${what} is carried over from ${from} and the user hasn't confirmed it on the storyboard yet: as in "Picking a style" under "Main style and hard rules", the sentence to write is: "${say}"`
    },
  },
})
