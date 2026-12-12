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
      '换了主风格：已拆的分镜不自动重拆；照 skill『拆分镜』（storyboard-rough）的「风格」，回复里写明哪几条可能要照新风格重拆',
    brandLayer: '品牌风格：照『主风格和底线』守其必守，总述用风格插件的 get_usage 读（section overview）',
    noStyle: '这一条没有风格：照『主风格和底线』的「挑风格」',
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
    noStyle: 'This panel has no style: see "Picking a style" under "Main style and hard rules"',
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
