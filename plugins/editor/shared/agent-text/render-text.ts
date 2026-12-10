import { bilingual } from '@dfs/contracts'

export const renderTextAgentText = bilingual({
  zh: {
    unknownStage: '（不知道是哪一步）',
    unknownReason: '不知道',
    failedHead: (record: unknown, record2: unknown, by: unknown) => `出片失败：${record}（${record2}，${by}点的出片）`,
    settingsLine: (settings: unknown) => `出片要求：${settings}`,
    reason: (reason: string) => `原因：${reason}`,
    stoppedAt: (stage: unknown) => `停在：${stage}`,
    took: (startedAt: unknown, out: unknown) => `用了 ${startedAt}；要出到 ${out}`,
    changed: (note: unknown) => `这一轮改了：${note}`,
    ask: '请看看为什么失败、改好工程，再用剪辑的 render 工具重新出片。',
    logTail: (HANDOFF_LOG_LINES: unknown) => `出片日志的最后 ${HANDOFF_LOG_LINES} 行：`,
    line: (record: unknown, result: unknown, by: unknown, record2: unknown, startedAt: unknown) =>
      `${record}：${result}（${by}点的，${record2}，用了 ${startedAt}）`,
    lineNote: (base: unknown, note: unknown) => `${base}；改了：${note}`,
  },
  en: {
    unknownStage: '(unknown stage)',
    unknownReason: 'unknown',
    failedHead: (record: unknown, record2: unknown, by: unknown) =>
      `Render failed: ${record} (${record2}, render started by ${by})`,
    settingsLine: (settings: unknown) => `Render settings: ${settings}`,
    reason: (reason: string) => `Reason: ${reason}`,
    stoppedAt: (stage: unknown) => `Stopped at: ${stage}`,
    took: (startedAt: unknown, out: unknown) => `Took ${startedAt}; output was to be ${out}`,
    changed: (note: unknown) => `This round changed: ${note}`,
    ask: 'Please find out why it failed, fix the engine, then render again with the editor’s render tool.',
    logTail: (HANDOFF_LOG_LINES: unknown) => `Last ${HANDOFF_LOG_LINES} lines of the render log:`,
    line: (record: unknown, result: unknown, by: unknown, record2: unknown, startedAt: unknown) =>
      `${record}: ${result} (started by ${by}, ${record2}, took ${startedAt})`,
    lineNote: (base: unknown, note: unknown) => `${base}; changed: ${note}`,
  },
})
