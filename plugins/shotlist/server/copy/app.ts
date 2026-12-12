import { bilingual } from '@dfs/contracts'

export const appCopy = bilingual({
  zh: {
    needTurnAction: '要给 threadId、turnId 和 action（check、apply）',
    needOps: '要给 ops',
    edit: '修改',
    needVersion: '要给 id、version 和 expected',
    needThrough: '要给 through',
    needIds: '要给 ids 或 all',
    noShotPage: '<!doctype html><meta charset="utf-8"><p>镜头不存在</p>',
    needShot: '要给 shot',
  },
  en: {
    needTurnAction: 'threadId, turnId and action (check, apply) are required',
    needOps: 'ops is required',
    edit: 'Edit',
    needVersion: 'id, version and expected are required',
    needThrough: 'through is required',
    needIds: 'ids or all is required',
    noShotPage: '<!doctype html><meta charset="utf-8"><p>Shot not found</p>',
    needShot: 'shot is required',
  },
})
