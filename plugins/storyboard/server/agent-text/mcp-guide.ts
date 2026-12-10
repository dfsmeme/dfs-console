import { bilingual } from '@dfs/contracts'

export const guideText = bilingual({
  zh: {
    mcpInstructions: `分镜插件：读写这个项目的分镜表。分镜只在插件里，不在工程里读写分镜文件。做片子的流程和每一步的 skill 在对话开头的「做片子的流程和目录」里，这里只说工具。
- 分镜表分两层。粗分镜是编导的一条，叫"第 4 条"：口播（一句一项，带句 ID；没有口播写秒数）、画面描述、风格、关联素材（表上叫配图素材）、备注。镜头挂在粗分镜下面，叫"第 4 条的第 2 个镜头"、写成 4.2：对着这条口播的哪几句（句 ID）、关键帧（画面稿 HTML）、怎么动（motion）、和下一个镜头怎么接（transition，最后一个镜头接下一条的第一个）。镜头没有自己的风格和素材，跟着它的粗分镜。
- 整份有文案（script）、画幅（size）和风格；unplaced 是文案里还没落进哪条口播的句子。
- design 写着设计到哪了：粗稿（还没有画好的镜头）、已设计、设计待更新（关键帧画好以后口播、画面描述、配图素材又改了，或有口播未落入镜头、有镜头还没画；designChanges 写着是哪个镜头、改了什么）。build 写着每个镜头在项目的工程里做到哪了，画面待更新时 buildChanges 写着关键帧、怎么动、怎么接、风格改了什么。
- 风格：整份挑一套主风格（mainStyle），管这个工程从拆粗分镜到出片的每个环节，各环节怎么做写在风格插件里它的用法里；整份还能挂品牌风格、写风格描述。每条粗分镜能另挂风格（不是品牌的只用它的长相）、写自己的风格描述。get_panels 的 style 是一条叠好的几层，从高到低：品牌风格、这一条的风格描述、这一条另挂的长相、整份的风格描述、主风格；每层带长相全文、来自哪里、是不是品牌（brand）。
- 加粗分镜、加镜头不用 version；改已有的要带读到的 version，报冲突就重新读再改。
- 返回里的 link 是分镜在工作台里的地址。`,
    baseline: [
      '口播只从文案原样取',
      '画幅照分镜表',
      '竖屏平台界面盖住的地方不放要看的内容',
      '样片整片一条时间线带镜头标记',
      '品牌风格',
    ],
    mainUsage: '照『主风格和底线』读主风格这一步的一节',
    noMain: '整份还没有主风格：照『主风格和底线』的「挑风格」先问负责人',
    mainDeclined: '负责人说过不用主风格：照 skill 里通用的规矩做，不再问',
    mainChanged:
      '换了主风格：已拆的粗分镜不自动重拆；照 skill『拆粗分镜』（storyboard-rough）的「风格」，回复里写明哪几条可能要照新风格重拆',
    brandLayer: '品牌风格：守它的总述和长相，总述用风格插件的 get_usage 读（section overview）',
    lookLayer: '另挂的：只用它的长相',
    uncovered: '这几句还没落在哪个镜头上：照 skill『做设计』（storyboard-design）的「拆镜头」放进一个镜头再回复',
    seeExamples:
      '这一层的「长相」挂着示例：照 skill『做设计』（storyboard-design）的「风格」，画关键帧前用风格插件的 get_usage 读它的长相（section look）、view_example 看示例',
    noStyle: '这一条没有风格：照『主风格和底线』的「挑风格」',
    lookAgain: '照 skill『做设计』（storyboard-design）的「自查」一条条查，有一张不合格就改好再看。',
    drawnNext: '画了关键帧：照 skill『做设计』（storyboard-design）的「自查」，用 look_at_keyframes 看过再回复',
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
    mcpInstructions: `Storyboard plugin: reads and writes this project's storyboard. The storyboard lives only in the plugin; don't read or write storyboard files in the engine. The video workflow and the skill for each step are in "Video workflow and guide index" at the top of the chat; this only covers the tools.
- The storyboard has two layers. A panel is one of the director's entries, called "panel 4": voiceover (one sentence per item with a sentence ID; without voiceover, a number of seconds), visual description, style, linked materials (called image materials on the board) and notes. Shots hang under a panel, called "shot 2 of panel 4" and written 4.2: which sentences of the panel's voiceover it covers (sentence IDs), the keyframe (keyframe HTML), how it moves (motion) and how it joins the next shot (transition; the last shot joins the first shot of the next panel). Shots have no style or materials of their own; they follow their panel.
- The whole storyboard has a script, a size and styles; unplaced lists script sentences not yet in any panel's voiceover.
- design tells how far design has got: rough (shots not drawn yet), designed, design needs update (after keyframes were drawn the voiceover, visual description or image materials changed, or some voiceover isn't in a shot, or some shot isn't drawn; designChanges says which shot and what changed). build tells how far each shot has got in the project's engine; when the visuals need an update, buildChanges says what changed in the keyframe, motion, transition or style.
- Styles: the whole storyboard picks one main style (mainStyle), which governs every stage of this engine from splitting into panels to rendering; how to do each stage is in its usage in the styles plugin. The whole storyboard can also hang brand styles and write style notes. Each panel can hang extra styles (non-brand ones only lend their look) and write its own style notes. The style in get_panels is a stack of layers, highest first: brand styles, this panel's style notes, the looks this panel hangs, the whole storyboard's style notes, the main style; each layer carries the full look, where it comes from and whether it is a brand (brand).
- Adding panels or shots needs no version; changing existing ones needs the version you read; on a conflict, read again and redo the change.
- link in results is the storyboard's address in the console.`,
    baseline: [
      'voiceover only taken word for word from the script',
      'size as in the storyboard',
      'nothing that must be seen where portrait platform UI covers it',
      'the whole sample on one timeline with shot markers',
      'brand styles',
    ],
    mainUsage: 'read the main style section for this step, as in "Main style and hard rules"',
    noMain:
      'The storyboard has no main style yet: ask the user first, as in "Picking a style" under "Main style and hard rules"',
    mainDeclined: "The user said not to use a main style: follow the skill's general rules and don't ask again",
    mainChanged:
      'The main style changed: panels already split are not split again automatically; follow "Style" in the skill "Split into panels" (storyboard-rough) and say in your reply which panels may need splitting again for the new style',
    brandLayer:
      'Brand style: keep to its overview and look; read the overview with the styles plugin’s get_usage (section overview)',
    lookLayer: 'Hung extra: only its look is used',
    uncovered:
      'These sentences aren\'t in any shot yet: put them in a shot as in "Splitting into shots" in the skill "Design shots" (storyboard-design), then reply',
    seeExamples:
      'This layer\'s look has examples attached: as in "Style" in the skill "Design shots" (storyboard-design), before drawing keyframes read its look with the styles plugin’s get_usage (section look) and look at the examples with view_example',
    noStyle: 'This panel has no style: see "Picking a style" under "Main style and hard rules"',
    lookAgain:
      'Go through "Self-check" in the skill "Design shots" (storyboard-design) item by item; if any frame fails, fix it and look again.',
    drawnNext:
      'Keyframes drawn: as in "Self-check" in the skill "Design shots" (storyboard-design), look at them with look_at_keyframes before replying',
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
