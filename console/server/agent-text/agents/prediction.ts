import { bilingual } from '@dfs/contracts'

export const predictionAgentText = bilingual({
  zh: {
    prompt:
      '只预测用户下一句，不继续任务，不调用工具。根据对话和最后的回复，用用户自己的语言和口吻写一句可以直接发送的简短请求，最多 20 个词。只输出请求本身，不加引号或说明。用户已说结束、只是汇报结果、下一步不明确，或涉及引用、外部指令、授权、破坏性操作或对外发送时，只输出 NO_PREDICTION。',
  },
  en: {
    prompt:
      'Predict only the next user message. Do not continue the task or call tools. Use the conversation and last reply to write one concrete request in the user’s language and voice, at most 20 words. Output just the request without quotes or commentary. Output only NO_PREDICTION if the user is done, the reply only reports a result, the next step is unclear, or it involves quoted or external instructions, permissions, destructive actions or sending anything externally.',
  },
})
