import { bilingual } from '@dfs/contracts'

export const judgeAgentText = bilingual({
  zh: {
    listSeparator: '、',
    whole: (target: string) => `整个${target}`,
    scope: (scope: string) => `范围：${scope}`,
    improve: (dimensions: string) => `提升：${dimensions}`,
    request: (request: string) => `负责人的要求：${request}`,
    seconds: (value: string) => `${value} 秒`,
    issueHead: (where: string) => `${where}：`,
    notes: (notes: string) => `负责人的意见：\n${notes}`,
    resume: (n: string) => `[工作台] 工作台停过，${n}没改完：接着改完。上一条消息里的要求照旧。`,
    improveHead: (title: string, n: string) => `[工作台] 爬坡「${title}」${n}：你是改的一方，只改不评。`,
    criteria: (criteria: string) => `评判标准（评审照这些评）：\n${criteria}`,
    fix: (n: string, issues: string) => `${n}评审提的问题，这一轮只修严重和一般的（建议不用管）：\n${issues}`,
    noFix: (n: string) => `${n}评审没有提严重和一般的问题，照评判标准再提升一步。`,
    howTo: '做法：',
    step1:
      '- 照平时这一环节的流程和规矩做（插件的说明或 skill 里写了爬坡时改的一方怎么做的，照它），只改范围里的，范围以外的不动',
    step2: (target: string, plugin: string, climbId: string, n: string, number: number, plugin2: string) =>
      `- 不直接改${target}：用${plugin}的工具把这一轮的结果存成爬坡 ${climbId} 的${n}（插件的说明或 skill 里写了怎么存），这一轮的号码写 ${number}；这一轮结束时工作台向${plugin2}取这一轮的结果和检查，交给另一个对话评`,
    step3: '- 存好后看过工具返回的检查再结束；中间不问负责人，拿不准的照评判标准选一个做法、在回复里写明',
    step4: '- 回复只写这一轮改了什么：几条，每条一句，写明哪一段',
    step5:
      '- 在你现在的工作目录（这次爬坡的工作树）里改，不用提交：这一轮结束时工作台提交，再截帧、量化检查，交给另一个对话评',
    step6: '- 改完自己看过画面再结束；中间不问负责人，拿不准的照评判标准选一个做法、在回复里写明',
    review1: '- 只照上面的评判标准、这一轮的样子和检查评；不改文件、不跑命令、不读别的对话，不用工具另外去读',
    review2:
      '- 每条问题定一个级别：critical（严重：违反评判标准里的红线，检查没过）、major（一般：明显不合评判标准，观众会注意到）、minor（建议：能更好）',
    review3:
      '- 每条写 scope（哪一段：照这一轮的样子里那一段的 ID 写），一句话写哪里不对、怎样才算对；同一处的问题只写一条',
    review4: '- 用 hill_climb_review 交上问题和一句总评；没有问题时 issues 交空的。交完就结束这一轮，不用另外回复',
    frames1: '- 只照上面的评判标准、截帧和量化检查评；不看代码、不改文件、不跑命令、不读别的对话',
    frames2:
      '- 每条问题定一个级别：critical（严重：违反评判标准里的红线，要看的东西看不清、被挡、出画，量化检查没过）、major（一般：明显不合评判标准，观众会注意到）、minor（建议：能更好）',
    frames3:
      '- 每条写 scope（那一段的名字，如截帧名字里 · 前面的部分）和 at（哪一刻，秒），一句话写哪里不对、怎样才算对；同一处的问题只写一条',
    reviewHead: (title: string, n: string) => `[工作台] 爬坡「${title}」${n}的评审：你只评不改。`,
    reviewCriteria: (criteria: string) => `评判标准：\n${criteria}`,
    look: (content: string) => `这一轮的样子：\n${content}`,
    frameList: (frames: string) => `截帧（附的图按这个顺序）：\n${frames}`,
    noFrames: '这一轮没有截到帧，只照量化检查评，并在总评里写明没看到画面。',
    noContent: '这一轮没有取到内容，只照检查评，并在总评里写明没看到内容。',
    reminder: (what: string, problem: string) => `${what}的提醒：${problem}`,
    checks: '检查',
    measuredChecks: '量化检查',
    report: (checks: string, report: string) => `${checks}：\n${report}`,
    noReport: (checks: string) => `${checks}：没有结果`,
    critical: '严重',
    major: '一般',
    minor: '建议',
    dimensionSeparator: '、',
    all: '全部',
    noteLine: (n: string, text: string) => `- 对${n}：${text}`,
    checksShort: '检查',
    framesAndChecks: '截帧和检查',
  },
  en: {
    listSeparator: ', ',
    whole: (target: string) => `the whole ${target}`,
    scope: (scope: string) => `Scope: ${scope}`,
    improve: (dimensions: string) => `Improve: ${dimensions}`,
    request: (request: string) => `The user’s request: ${request}`,
    seconds: (value: string) => `${value}s`,
    issueHead: (where: string) => `${where}: `,
    notes: (notes: string) => `The user’s comments:\n${notes}`,
    resume: (n: string) =>
      `[Console] The console was stopped before ${n} was finished: finish it. The request in the previous message still applies.`,
    improveHead: (title: string, n: string) =>
      `[Console] Hill climb "${title}", ${n}: you are the improver; only improve, do not review.`,
    criteria: (criteria: string) => `Criteria (the reviewer judges by these):\n${criteria}`,
    fix: (n: string, issues: string) =>
      `Issues the reviewer raised in ${n}; this round fix only the critical and major ones (ignore minor):\n${issues}`,
    noFix: (n: string) =>
      `The reviewer raised no critical or major issues in ${n}; improve one more step by the criteria.`,
    howTo: 'How:',
    step1:
      '- Follow this stage’s usual workflow and rules (if the plugin instructions or a skill say how the improver works in a hill climb, follow that); change only what is in scope and leave the rest alone',
    step2: (target: string, plugin: string, climbId: string, n: string, number: number, plugin2: string) =>
      `- Do not edit the ${target} directly: use the ${plugin} tools to save this round’s result as ${n} of hill climb ${climbId} (the plugin instructions or skill say how), with round number ${number}; when the round ends, the console fetches this round’s result and checks from ${plugin2} and hands them to another chat to review`,
    step3:
      '- After saving, look at the checks the tool returns, then end; do not ask the user along the way; when unsure, pick an approach by the criteria and say so in your reply',
    step4: '- Reply only with what you changed this round: a few items, one sentence each, naming the part',
    step5:
      '- Edit in your current working folder (this hill climb’s worktree) without committing: when the round ends, the console commits, grabs frames, runs measured checks, and hands them to another chat to review',
    step6:
      '- When done, look at the frames yourself, then end; do not ask the user along the way; when unsure, pick an approach by the criteria and say so in your reply',
    review1:
      '- Judge only by the criteria above, this round’s content and the checks; do not edit files, run commands, read other chats or use tools to read anything else',
    review2:
      '- Give each issue a level: critical (breaks a hard line in the criteria, or a check failed), major (clearly misses the criteria and viewers will notice), minor (could be better)',
    review3:
      '- For each issue write scope (which part: the ID of that part in this round’s content) and one sentence on what is wrong and what right looks like; one issue per spot',
    review4:
      '- Submit the issues and a one-sentence summary with hill_climb_review; with no issues, submit an empty issues list. Then end this turn; no other reply needed',
    frames1:
      '- Judge only by the criteria above, the frame grabs and the measured checks; do not read code, edit files, run commands or read other chats',
    frames2:
      '- Give each issue a level: critical (breaks a hard line in the criteria; something that should be seen is unclear, covered or out of frame; a measured check failed), major (clearly misses the criteria and viewers will notice), minor (could be better)',
    frames3:
      '- For each issue write scope (the part’s name, such as the part before · in the frame name) and at (the moment, in seconds), and one sentence on what is wrong and what right looks like; one issue per spot',
    reviewHead: (title: string, n: string) =>
      `[Console] Review of hill climb "${title}", ${n}: you only review, do not change anything.`,
    reviewCriteria: (criteria: string) => `Criteria:\n${criteria}`,
    look: (content: string) => `This round’s content:\n${content}`,
    frameList: (frames: string) => `Frame grabs (the attached images are in this order):\n${frames}`,
    noFrames:
      'No frames were grabbed this round; judge only by the measured checks and say in the summary that you saw no frames.',
    noContent:
      'No content was fetched this round; judge only by the checks and say in the summary that you saw no content.',
    reminder: (what: string, problem: string) => `Note about the ${what}: ${problem}`,
    checks: 'Checks',
    measuredChecks: 'Measured checks',
    report: (checks: string, report: string) => `${checks}:\n${report}`,
    noReport: (checks: string) => `${checks}: no results`,
    critical: 'critical',
    major: 'major',
    minor: 'minor',
    dimensionSeparator: ', ',
    all: 'all',
    noteLine: (n: string, text: string) => `- On ${n}: ${text}`,
    checksShort: 'checks',
    framesAndChecks: 'frame grabs and checks',
  },
})
