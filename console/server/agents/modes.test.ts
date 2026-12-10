import { describe, expect, it } from 'vitest'
import { PERMISSION_MODES } from '../../shared/api.ts'
import {
  CLAUDE_MODE_FALLBACKS,
  CLAUDE_PERMISSION_MODES,
  CODEX_TURN_POLICIES,
  codexDeveloperInstructions,
} from './modes.ts'

describe('权限模式照 T3 Code 映射', () => {
  it('四档都有', () => {
    expect(PERMISSION_MODES).toEqual(['supervised', 'auto-accept-edits', 'auto', 'full-access'])
  })

  it('Claude', () => {
    expect(CLAUDE_PERMISSION_MODES).toEqual({
      supervised: 'default',
      'auto-accept-edits': 'acceptEdits',
      auto: 'auto',
      'full-access': 'bypassPermissions',
    })
  })

  it('Claude 的设置禁用时：全部放行降到让助手自己判断，再降到每次都问', () => {
    expect(CLAUDE_MODE_FALLBACKS.bypassPermissions).toBe('auto')
    expect(CLAUDE_MODE_FALLBACKS.auto).toBe('default')
    expect(CLAUDE_MODE_FALLBACKS.default).toBeUndefined()
  })

  it('Codex：approvalPolicy、approvalsReviewer、sandboxPolicy', () => {
    expect(CODEX_TURN_POLICIES.supervised).toEqual({
      approvalPolicy: 'on-request',
      approvalsReviewer: 'user',
      sandboxPolicy: { type: 'readOnly' },
    })
    expect(CODEX_TURN_POLICIES['auto-accept-edits']).toEqual({
      approvalPolicy: 'on-request',
      approvalsReviewer: 'user',
      sandboxPolicy: { type: 'workspaceWrite' },
    })
    expect(CODEX_TURN_POLICIES.auto).toEqual({
      approvalPolicy: 'on-request',
      approvalsReviewer: 'auto_review',
      sandboxPolicy: { type: 'workspaceWrite' },
    })
    expect(CODEX_TURN_POLICIES['full-access']).toEqual({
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
    })
  })

  it('Codex 的开发者说明：只读沙箱里改文件照常用 apply_patch，要写东西的命令申请提权', () => {
    expect(codexDeveloperInstructions(undefined, 'zh')).toContain('apply_patch')
    expect(codexDeveloperInstructions(undefined, 'zh')).toContain('require_escalated')
  })
})
