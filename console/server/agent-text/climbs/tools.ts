import { bilingual } from '@dfs/contracts'

export const climbToolsText = bilingual({
  zh: {
    results: {
      commit: '每轮是工作树上的一次提交，负责人挑一轮合回',
      proposal: '每轮是插件另存的一版建议，负责人在插件里逐条采纳',
    },
    noTargets: '现在没有插件提供爬坡。',
    targets: (list: string) => `能爬坡的：${list}。`,
    target: (name: string, target: string, dimensions: string, scopeHint: string | null, result: string) =>
      `${name}（target ${target}，维度 ${dimensions}${scopeHint ? `，范围写${scopeHint}` : ''}，${result}）`,
    dimension: (id: string, name: string) => `${id} ${name}`,
    dimensionSeparator: '、',
    targetSeparator: '；',
    prepare: {
      title: '准备爬坡',
      description: [
        '准备一次爬坡：工作台跑几轮"一个子对话改、另一家助手的子对话评"，每轮留下这一轮的结果（工作树上的一次提交和截帧、量化检查，或插件另存的一版建议和插件的检查，看下面每种爬坡）、分级的问题（严重、一般、建议），到没有严重的问题、连续两轮问题没有变少、用完轮数或负责人停下为止；先评一次原样。',
        '这个工具只建一张设置卡片：负责人在卡片上改维度、范围、轮数、要求、评判标准和改、评用哪家助手，点"开始"后工作台自己跑，中间不再问。调完不用等、不用轮询，结束这一轮；停下后对话里有总结卡片，每轮是提交的负责人挑了一轮会让你用 git 合回。',
        'criteria 是评判标准，每条一句能判断对错的话，写 source（style：主风格这一环节用法里的红线和要查的项；rule：工作台通用的规矩；owner：负责人说的）和 dimension（属于哪个维度，都适用的不写）。request 是负责人的一句要求，会自动算进评判标准。',
      ],
      target: '爬什么（插件声明的 target）；只有一种时不用写',
      name: '这次爬坡的名字，短；不写按 target 起',
      dimensions: '要提升的维度 ID，可多选',
      scope: '范围：几段的 ID（插件认的，见下面每种爬坡的说明）；不写是整个',
      maxRounds: (count: number) => `轮数上限，默认 ${count}`,
      request: '负责人的一句要求',
      criteria: '评判标准，每条一句',
    },
    status: {
      title: '查爬坡',
      description:
        '查这个对话发起的爬坡：状态、为什么停、每一轮的提交、改了什么、各级问题数、推荐哪一轮、负责人挑了哪一轮、合回没有。climbId 不写列出这个对话的全部。',
      climbId: '爬坡 ID（climb_ 开头）',
    },
    review: {
      title: '交评审',
      description:
        '爬坡的评审交这一轮的问题：issues 每条写 severity（critical 严重、major 一般、minor 建议）、scope（哪一段的名字，如截帧名字里 · 前面的部分）、at（哪一刻，秒）、text（一句话：哪里不对、怎样才算对）；summary 一句总评。没有问题时 issues 交空的。交完结束这一轮。',
    },
    adoption: (plugin: string) => `建议由负责人在${plugin}里逐条采纳`,
    unknownScope: (ids: string) => `范围里这几段插件没认出来：${ids}`,
    prepared: '设置卡片已放进对话：负责人在卡片上改、点"开始"后工作台自己跑。不用等、不用轮询，结束这一轮',
    notOwned: '没有这次爬坡，或者不是这个对话发起的',
  },
  en: {
    results: {
      commit: 'each round is one commit on the worktree; the user picks a round to merge back',
      proposal:
        'each round is a version of suggestions saved by the plugin; the user adopts them one by one in the plugin',
    },
    noTargets: 'No plugin offers a hill climb right now.',
    targets: (list: string) => `Available hill climbs: ${list}.`,
    target: (name: string, target: string, dimensions: string, scopeHint: string | null, result: string) =>
      `${name} (target ${target}; dimensions ${dimensions}${scopeHint ? `; scope is ${scopeHint}` : ''}; ${result})`,
    dimension: (id: string, name: string) => `${id} ${name}`,
    dimensionSeparator: ', ',
    targetSeparator: '; ',
    prepare: {
      title: 'Prepare a hill climb',
      description: [
        'Prepares a hill climb: the console runs rounds of "one child chat improves, a child chat of another agent reviews". Each round leaves its result (a commit on the worktree with frame grabs and measured checks, or a version of suggestions saved by the plugin with the plugin’s checks; see each kind below) and graded issues (critical, major, minor), until no critical issues remain, issues have not gone down for two rounds in a row, the rounds run out, or the user stops it; the original is reviewed once first. ',
        'This tool only creates a settings card: on the card the user adjusts dimensions, scope, rounds, request, criteria and which agents improve and review, and after "Start" the console runs on its own without asking again. After calling it, do not wait or poll; end this turn. When it stops, a summary card appears in the chat; for commit rounds, when the user picks a round you will be asked to merge it back with git. ',
        'criteria are the judging criteria, each one sentence that can be judged right or wrong, with source (style: hard lines and checks in the main style’s usage for this stage; rule: the console’s general rules; owner: what the user said) and dimension (which dimension it belongs to; leave out if it applies to all). request is one sentence from the user and is added to the criteria automatically. ',
      ],
      target: 'What to climb (a target declared by a plugin); not needed when there is only one',
      name: 'A short name for this hill climb; left out, it comes from the target',
      dimensions: 'IDs of the dimensions to improve; can be several',
      scope: 'Scope: IDs of the parts (as the plugin knows them; see each kind below); left out is everything',
      maxRounds: (count: number) => `Maximum rounds, default ${count}`,
      request: 'One sentence from the user',
      criteria: 'Judging criteria, one sentence each',
    },
    status: {
      title: 'Check hill climbs',
      description:
        'Checks hill climbs started by this chat: status, why it stopped, each round’s commit, what changed, issue counts by level, which round is recommended, which round the user picked, and whether it was merged back. Leave out climbId to list all of this chat’s hill climbs.',
      climbId: 'Hill climb ID (starts with climb_)',
    },
    review: {
      title: 'Submit a review',
      description:
        'The hill climb reviewer submits this round’s issues: each item in issues has severity (critical, major, minor), scope (the part’s name, such as the part before · in the frame name), at (the moment, in seconds) and text (one sentence: what is wrong and what right looks like); summary is a one-sentence overall verdict. With no issues, submit an empty issues list. End this turn after submitting.',
    },
    adoption: (plugin: string) => `The user adopts the suggestions one by one in ${plugin}`,
    unknownScope: (ids: string) => `The plugin did not recognize these parts of the scope: ${ids}`,
    prepared:
      'The settings card is in the chat: the user adjusts it and presses "Start", then the console runs on its own. Do not wait or poll; end this turn',
    notOwned: 'No such hill climb, or it was not started by this chat',
  },
})
