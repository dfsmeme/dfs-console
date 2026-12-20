import type { PermissionMode as ClaudePermissionMode } from '@anthropic-ai/claude-agent-sdk'
import { bothOf, type Language, type LocalizedText } from '@dfs/contracts'
import type { PermissionMode } from '../../shared/api.ts'
import { modesAgentText } from '../agent-text/agents/modes.ts'
import { modesCopy } from '../copy/agents/modes.ts'

export const CLAUDE_PERMISSION_MODES: Record<PermissionMode, ClaudePermissionMode> = {
  supervised: 'default',
  'auto-accept-edits': 'acceptEdits',
  auto: 'auto',
  'full-access': 'bypassPermissions',
}

export const CLAUDE_MODE_FALLBACKS: Partial<Record<ClaudePermissionMode, ClaudePermissionMode>> = {
  bypassPermissions: 'auto',
  auto: 'default',
}

export const CLAUDE_MODE_NAMES: Partial<Record<ClaudePermissionMode, LocalizedText>> = {
  default: bothOf(modesCopy, 'supervised'),
  acceptEdits: bothOf(modesCopy, 'autoAcceptEdits'),
  auto: bothOf(modesCopy, 'auto'),
  bypassPermissions: bothOf(modesCopy, 'fullAccess'),
}

export type CodexApprovalPolicy =
  | 'untrusted'
  | 'on-request'
  | 'never'
  | {
      granular: {
        mcp_elicitations: boolean
        request_permissions: boolean
        rules: boolean
        sandbox_approval: boolean
        skill_approval: boolean
      }
    }

export interface CodexTurnPolicy {
  approvalPolicy: CodexApprovalPolicy
  approvalsReviewer: 'user' | 'auto_review'
  sandboxPolicy: { type: 'readOnly' | 'workspaceWrite' | 'dangerFullAccess' }
}

export const CODEX_TURN_POLICIES: Record<PermissionMode, CodexTurnPolicy> = {
  supervised: {
    approvalPolicy: 'on-request',
    approvalsReviewer: 'user',
    sandboxPolicy: { type: 'readOnly' },
  },
  'auto-accept-edits': {
    approvalPolicy: 'on-request',
    approvalsReviewer: 'user',
    sandboxPolicy: { type: 'workspaceWrite' },
  },
  auto: {
    approvalPolicy: 'on-request',
    approvalsReviewer: 'auto_review',
    sandboxPolicy: { type: 'workspaceWrite' },
  },
  'full-access': {
    approvalPolicy: {
      granular: {
        mcp_elicitations: true,
        request_permissions: false,
        rules: false,
        sandbox_approval: false,
        skill_approval: false,
      },
    },
    approvalsReviewer: 'user',
    sandboxPolicy: { type: 'dangerFullAccess' },
  },
}

export function codexSandboxNote(language: Language) {
  return modesAgentText[language].sandboxNote
}

export function codexDeveloperInstructions(
  extra: string | undefined,
  language: Language,
  login?: 'local' | 'apiKey' | 'chatgpt',
) {
  const copy = modesAgentText[language]
  const image = login === 'local' ? copy.nativeImage : login ? copy.consoleImage : null
  return [codexSandboxNote(language), image, extra].filter(Boolean).join('\n\n')
}
