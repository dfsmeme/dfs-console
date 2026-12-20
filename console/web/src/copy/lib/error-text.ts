import { bilingual } from '@dfs/contracts'
import type { TurnRetry } from '../../../../shared/api'

type Value = string | number | null | undefined

const LATIN_EDGE = /^[\x21-\x7e]|[\x21-\x7e]$/

function named(who: Value) {
  const text = String(who ?? '')
  return LATIN_EDGE.test(text) ? ` ${text} ` : text
}

function leading(who: Value) {
  return named(who).trimStart()
}

export const errorTextCopy = bilingual({
  zh: {
    turnFailed: '本轮出错',
    failedWith: (TURN_FAILED: Value, first: Value) => `${TURN_FAILED}：${first}`,
    service: '模型服务',
    status: (status: Value) => `（${status}）`,
    kinds: {
      auth: (who: Value) => `${leading(who)}的登录已失效`,
      usage: (who: Value) => `${leading(who)}的额度已用完`,
      rateLimit: (who: Value) => `${leading(who)}限流，请求太频繁`,
      contextWindow: () => '会话已超出模型的上下文上限，请新建会话继续',
      badRequest: (who: Value) => `${leading(who)}拒绝本次请求`,
      server: (who: Value) => `${leading(who)}的服务出错`,
      network: (who: Value) => `与${named(who)}的连接断开`,
      exited: () => '助手进程意外退出',
      startup: () => '助手启动失败',
      unknown: () => '本轮出错',
    },
    kind: (kind: Value, retryable: boolean) => `归类：${kind}${retryable ? '（可重试）' : ''}`,
    retried: (count: Value) => `已自动重试 ${count} 次`,
    retrying: (attempt: Value, max: Value) => `本轮出错，正在重试（${attempt}/${max}）`,
    retryIn: (seconds: Value, attempt: Value, max: Value) => `本轮出错，${seconds} 秒后重试（${attempt}/${max}）`,
    recovered: (count: Value) => `出错后自动重试 ${count} 次`,
    retryHistory: ({ waiting, attempt, max }: TurnRetry) =>
      `出错后已${waiting ? '安排' : '开始'}重试（${attempt}/${max}），结果未知`,
    stopRetry: '停止重试',
    continue: '继续',
    recover: '接着做',
    pastInput: 'ChatGPT 套餐不支持当时的部分输入',
    rejectedInput: 'ChatGPT 套餐不支持本次的部分输入。选择“接着做”或发送新消息时，Codex 将在新的原生会话中继续',
    recoveryFailed: 'Codex 恢复上下文失败，已停止。请核对进度后发送新消息',
  },
  en: {
    turnFailed: 'This turn failed',
    failedWith: (TURN_FAILED: Value, first: Value) => `${TURN_FAILED}: ${first}`,
    service: 'The model service',
    status: (status: Value) => ` (${status})`,
    kinds: {
      auth: (who: Value) => `${who} sign-in expired`,
      usage: (who: Value) => `${who} usage limit reached`,
      rateLimit: (who: Value) => `${who} rate limit reached`,
      contextWindow: () => 'Chat exceeds the model’s context limit. Continue in a new chat',
      badRequest: (who: Value) => `${who} rejected the request`,
      server: (who: Value) => `${who} service error`,
      network: (who: Value) => `Connection to ${who} lost`,
      exited: () => 'The agent process exited unexpectedly',
      startup: () => "The agent couldn't start",
      unknown: () => 'This turn failed',
    },
    kind: (kind: Value, retryable: boolean) => `Kind: ${kind}${retryable ? ' (retryable)' : ''}`,
    retried: (count: Value) => `Automatic retries: ${count}`,
    retrying: (attempt: Value, max: Value) => `Error. Retrying (${attempt}/${max})`,
    retryIn: (seconds: Value, attempt: Value, max: Value) => `Error. Retrying in ${seconds}s (${attempt}/${max})`,
    recovered: (count: Value) => `Recovered after ${count} automatic retries`,
    retryHistory: ({ waiting, attempt, max }: TurnRetry) =>
      `Retry ${waiting ? 'scheduled' : 'started'} after an error (${attempt}/${max}). Outcome unknown`,
    stopRetry: 'Stop retrying',
    continue: 'Continue',
    recover: 'Resume work',
    pastInput: 'The ChatGPT plan didn’t support part of that input',
    rejectedInput:
      'The ChatGPT plan doesn’t support part of this input. Select Resume work or send a message to continue in a new Codex session',
    recoveryFailed: 'Codex stopped because it couldn’t restore context. Check progress before sending a new message',
  },
})
