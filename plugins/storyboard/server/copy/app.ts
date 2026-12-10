import { bilingual } from '@dfs/contracts'

export const appCopy = bilingual({
  zh: {
    climbNeedConsole: '爬坡要在工作台中打开分镜',
    needClimbScope: '要给 climbId、scope 和 round',
    needRound: '要给 round',
    needItems: '要给 items 或 all',
    needRoundItems: '要给 round 和 items',
    needTurnAction: '要给 threadId、turnId 和 action（check、apply）',
    needOps: '要给 ops',
    edit: '修改',
    needVersion: '要给 id、version 和 expected',
    needThrough: '要给 through',
    noShotPage: '<!doctype html><meta charset="utf-8"><p>镜头不存在</p>',
    needShot: '要给 shot',
  },
  en: {
    climbNeedConsole: 'Open the storyboard in the console to climb',
    needClimbScope: 'climbId, scope and round are required',
    needRound: 'round is required',
    needItems: 'items or all is required',
    needRoundItems: 'round and items are required',
    needTurnAction: 'threadId, turnId and action (check, apply) are required',
    needOps: 'ops is required',
    edit: 'Edit',
    needVersion: 'id, version and expected are required',
    needThrough: 'through is required',
    noShotPage: '<!doctype html><meta charset="utf-8"><p>Shot not found</p>',
    needShot: 'shot is required',
  },
})
