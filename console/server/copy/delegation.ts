import { bilingual } from '@dfs/contracts'

export const delegationCopy = bilingual({
  zh: {
    question: '请在原会话回答当前问题。若已在别处回答，请刷新查看结果。',
    updateQuestions: '请更新操作端和助手端的工作台，再回到原会话回答。',
    denied: '这台电脑没有调用该助手的权限，或授权已经变更。请在助手所在电脑重新核对。',
    missing: '助手和项目所在的电脑需要直接互连、核对指纹并授权读取该项目。',
    changed: '电脑关系或项目授权已经变更。请重新选择，已收回授权的会话不能续聊。',
    busy: '上一轮还在处理，请等它结束再发。',
    disabled: '助手所在电脑未启用 Codex，或没有可用的默认模型。',
    version: '对方工作台不支持助手任务，或写入协议不同。请先更新工作台。',
    uncertain: '无法确认是否已受理。请先查看原会话和项目操作记录，不要重复提交。',
  },
  en: {
    question:
      'Answer the current question in the original session. If already answered elsewhere, refresh for the result.',
    updateQuestions: 'Update the operator and agent consoles, then return to the original session to answer.',
    denied: 'Agent access is missing or has changed. Check the grant on the computer running the agent.',
    missing:
      'Connect the agent and project computers directly, verify their fingerprints and grant project read access.',
    changed: 'The connection or project grant has changed. Choose again. Revoked sessions cannot resume.',
    busy: 'Wait for the previous turn to finish.',
    disabled: 'Codex is disabled on the agent computer or has no default model.',
    version: 'The other console lacks agent task support or has a different write protocol. Update the console first.',
    uncertain: 'Acceptance is unknown. Check the original session and project log before submitting again.',
  },
})
