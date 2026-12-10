import { bilingual } from '@dfs/contracts'

export const climbsAgentText = bilingual({
  zh: {
    noReview: '[工作台] 还没收到评审：用 hill_climb_review 交上问题和总评（没有问题时 issues 交空的），交完就结束。',
    noChanges:
      '[工作台] 工作树里没有改动：照上面的问题在当前工作目录里改文件，改完自己看过画面再结束，回复只写改了什么。',
    noResult:
      '[工作台] 还没取到这一轮存下的结果：照插件的说明或 skill 把这一轮的结果存好、看过检查再结束，回复只写改了什么。',
    issuesArray: 'issues 要是数组',
    badSeverity: (at: number) => `第 ${at} 条的 severity 只能是 critical、major、minor`,
    noText: (at: number) => `第 ${at} 条没写 text`,
    nested: '你在爬坡里改或评，不能再发起爬坡',
    noTargetFor: (target: string, known: string) => `没有「${target}」的爬坡；能用：${known}`,
    pickedHead: (title: string, n: string) => `[工作台] 负责人挑了爬坡「${title}」的${n}，合回工程：`,
    pickedMerge: (from: string, commit: string, branch: string, n: string) =>
      `在 ${from} 里用 git 合并提交 ${commit}（分支 ${branch} 上${n}的提交，前几轮的改动跟着一起进来，后面几轮的不要）。`,
    pickedTail:
      '有冲突自己解决，拿不准的问负责人；合完回复一句合了什么。其余几轮和工作树由负责人在卡片上确认后删，不要自己删。',
    reviewOnly: '只有爬坡的评审能交评审',
    notReviewing: (n: string) => `${n}已经不在评审了`,
    received: '收到了，结束这一轮，不用另外回复',
    separator: '、',
  },
  en: {
    noReview:
      '[Console] No review received yet: submit the issues and a summary with hill_climb_review (submit an empty issues list if there are none), then end.',
    noChanges:
      '[Console] No changes in the worktree: edit the files in the current working folder according to the issues above, look at the frames yourself when done, then end; reply only with what you changed.',
    noResult:
      '[Console] The result saved for this round has not been found yet: save this round’s result as the plugin instructions or skill say, look at the checks, then end; reply only with what you changed.',
    issuesArray: 'issues must be an array',
    badSeverity: (at: number) => `The severity of item ${at} can only be critical, major or minor`,
    noText: (at: number) => `Item ${at} has no text`,
    nested: 'You are improving or reviewing in a hill climb and cannot start another one',
    noTargetFor: (target: string, known: string) => `No hill climb for "${target}"; available: ${known}`,
    pickedHead: (title: string, n: string) =>
      `[Console] The user picked ${n} of hill climb "${title}"; merge it into the project:`,
    pickedMerge: (from: string, commit: string, branch: string, n: string) =>
      `In ${from}, use git to merge commit ${commit} (the commit of ${n} on branch ${branch}; earlier rounds’ changes come with it, later rounds’ do not).`,
    pickedTail:
      'Resolve conflicts yourself and ask the user when unsure; when merged, reply with one sentence on what you merged. The other rounds and the worktree are deleted by the user from the card; do not delete them yourself.',
    reviewOnly: 'Only the hill climb reviewer can submit a review',
    notReviewing: (n: string) => `${n} is no longer being reviewed`,
    received: 'Received. End this turn; no other reply needed',
    separator: ', ',
  },
})
