import { ASSET_ITEM_KEY, AssetId, copyOf, type Language } from '@dfs/contracts'
import type { InputRecovery, MessageInput, ThreadItem } from '../../shared/api.ts'
import { continueText } from '../../shared/continue-text.ts'
import { conversationsAgentText } from '../agent-text/threads/conversations.ts'
import { conversationsCopy } from '../copy/threads/conversations.ts'
import { isAssetSource } from './fresh-cards.ts'
import type { StoredItem } from './store.ts'

const OMIT_BLOCK =
  /(?:\x60{3}[\s\S]*?(?:\x60{3}|$)|~~~[\s\S]*?(?:~~~|$)|<view_context\b[^>]*>[\s\S]*?(?:<\/view_context>|$)|-----BEGIN [^-\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-\n]*PRIVATE KEY-----|$))/gi
const ERROR_PACKET = /subscription_sharing_|codexErrorInfo|additionalDetails|["']error["']\s*:/i
const CREDENTIAL =
  /((?:(?:access|refresh|id)[_-]?)?token|api[_ -]?key|password|passwd|client[_ -]?secret|secret|authorization|cookie|\u5bc6\u7801|\u5bc6\u94a5|\u4ee4\u724c|\u51ed\u636e|\u53e3\u4ee4)(["']?\s*(?:[:=\uff1a]|\bis\b|\u662f|\u4e3a)\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|(?:Bearer\s+|Basic\s+)?[^\s,;&\u3002\uff0c\uff1b]+)/gi
const SECRET_VALUE =
  /\b(?:Bearer|Basic)\s+[\w.+/=-]+|\b(?:sk-(?:proj-|svcacct-)?[\w-]{16,}|gh[pousr]_[\w-]{16,}|github_pat_[\w-]{16,}|(?:AKIA|ASIA)[A-Z0-9]{16}|eyJ[\w-]+\.[\w-]+\.[\w-]+)|[\w.+-]{1,64}@[\w.-]+\.[a-z]{2,}|data:[^,\s]+;base64,[\w+/=]+/gi

function excerpt(text: string) {
  const visible = text.replace(OMIT_BLOCK, ' ')
  if (ERROR_PACKET.test(visible)) return ''
  const trimmed = visible.replace(CREDENTIAL, '$1$2***').replace(SECRET_VALUE, '***').trim()
  return trimmed.length <= 800 ? trimmed : `${trimmed.slice(0, 799)}…`
}

const CONTINUE =
  /^(?:\u8bf7)?(?:\u7ee7\u7eed|\u63a5\u7740\u505a|\u63a5\u7740\u6765|continue|resume|go on)[\u3002.!\uff01\s]*$/i
const IGNORE_FILES =
  /(?:\u4e0d\u7528|\u65e0\u9700|\u5ffd\u7565|\u4e0d\u770b|\u8df3\u8fc7|\u4e0d\u9700\u8981|ignore|skip|without)[^\u3002\n]{0,10}(?:\u9644\u4ef6|\u56fe|\u6587\u4ef6|image|attachment|file)/i
const FILE_REFERENCE =
  /(?:\u9644\u4ef6|\u56fe|\u7167\u7247|\u6587\u4ef6|\u622a\u5c4f|image|attachment|file|photo|screenshot)/i
const PREVIOUS_FILE =
  /(?:\u4e0a(?:\u6b21|\u9762|\u4e00\u8f6e)|\u521a\u624d|\u4e4b\u524d|\u539f\u6765|\u90a3[\u5f20\u4efd\u4e2a])[^\u3002\n]{0,12}(?:\u9644\u4ef6|\u56fe|\u6587\u4ef6|\u622a\u56fe)|(?:previous|earlier|last|that)\s+(?:image|attachment|file|screenshot)/i

function userExcerpt(parts: string[]) {
  return parts.filter(Boolean).join('\n').slice(0, 800)
}

export interface RecheckedAssets {
  verified: ReadonlySet<string>
  text: string
}

export function recoveryUser(item: ThreadItem): item is Extract<ThreadItem, { type: 'user' }> {
  return item.type === 'user' && !item.from && (!item.steer || item.steer === 'delivered')
}

export function recoveryPrompt(
  items: StoredItem[],
  recovery: InputRecovery,
  message: MessageInput,
  language: Language,
  rechecked: RecheckedAssets | null = null,
) {
  const copy = copyOf(conversationsCopy)
  const continuing =
    recovery.intent === 'continue' || CONTINUE.test(message.text.trim()) || message.text === continueText(language)
  const history: { user?: string; assistant?: string; plan?: string; status?: string }[] = []
  let uncertain = false
  let images = false
  let completedOperations = 0
  let goal = false
  for (const { item, turnId } of items) {
    const latest = turnId === recovery.turnId
    if (recoveryUser(item)) {
      const cards = item.cards ?? (item.card ? [item.card] : [])
      const parts = [item.text, ...cards.map((card) => card.text)].map(excerpt)
      let user = userExcerpt(parts)
      if (latest) {
        goal ||= Boolean(user)
        const attached = item.images?.length || item.cards?.some((card) => card.images?.length || card.omittedImages)
        images ||=
          !IGNORE_FILES.test(user) &&
          (PREVIOUS_FILE.test(user) || Boolean(attached && (!user || FILE_REFERENCE.test(user))))
      }
      if (latest && rechecked && item.cards) {
        for (const [index, { source }] of item.cards.entries()) {
          if (!source || !isAssetSource(source)) continue
          const id = AssetId.safeParse(source.params[ASSET_ITEM_KEY])
          if (id.success && rechecked.verified.has(id.data)) parts[index + 1] = id.data
        }
        user = userExcerpt(parts)
      }
      if (user) history.push({ user })
    } else if (item.type === 'assistant') {
      const assistant = excerpt(item.text)
      if (assistant) history.push({ assistant })
    } else if (latest && item.type === 'plan') {
      for (const step of item.steps.slice(-6)) {
        const plan = excerpt(step.text)
        if (plan) history.push({ plan, status: step.status })
      }
    } else if (latest && (item.type === 'command' || item.type === 'tool' || item.type === 'file_change')) {
      if (item.status === 'completed') completedOperations++
      else if (
        item.status !== 'declined' &&
        !(item.type === 'command' && typeof item.exitCode === 'number') &&
        !(item.type === 'tool' && item.name === 'webSearch')
      )
        uncertain = true
    }
  }
  const supplied = message.images?.length || message.cards?.some((card) => card.images?.length)
  if (!supplied && !IGNORE_FILES.test(message.text) && ((continuing && images) || PREVIOUS_FILE.test(message.text)))
    return { error: copy.missingAttachment }
  if (continuing && uncertain) return { error: copy.uncertainAction }
  if (continuing && !goal && !supplied) return { error: copy.missingGoal }
  const users = history.filter((entry) => entry.user)
  const selected = new Set([users[0], ...users.slice(-3), ...history.slice(-8)])
  const text = conversationsAgentText[language]
  return {
    prompt: [
      text.history,
      JSON.stringify({ excerpts: history.filter((entry) => selected.has(entry)), completedOperations }),
      recovery.intent === 'continue' ? text.resumeTask : text.newTask,
      ...(rechecked ? ['', rechecked.text] : []),
    ].join('\n'),
  }
}
