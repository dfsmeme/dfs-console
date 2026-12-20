import { describe, expect, it } from 'vitest'
import {
  absoluteLink,
  changedFileMenuModel,
  changedPluginMenuModel,
  changesMenuModel,
  FILE_GONE,
  FILE_IS_DIR,
  FILE_MISSING,
  FILE_OUTSIDE,
  FILE_PENDING,
  fileLinkMenuModel,
  handoffMenuModel,
  messageMenuModel,
  NO_WINDOW_FOR_FILE,
  NO_WORDS,
  PLUGINS_PENDING,
  replyMenuModel,
  UNDO_DONE,
  UNDO_NOT_LATEST,
  UNDO_RUNNING,
  undoBlocker,
  viewLinkMenuModel,
  webLinkMenuModel,
  workStepMenuModel,
  workStepText,
  workStepTitle,
} from './chat-menu'
import type { WorkItem } from './work-log'

function actions<A extends string>(groups: { action: A }[][]) {
  return groups.map((group) => group.map((entry) => entry.action))
}

function reasons<A extends string>(groups: { action: A; disabled: string | null }[][]) {
  return Object.fromEntries(groups.flat().map((entry) => [entry.action, entry.disabled]))
}

function labels<A extends string>(groups: { action: A; label: string }[][]) {
  return Object.fromEntries(groups.flat().map((entry) => [entry.action, entry.label]))
}

describe('会话里的右键菜单', () => {
  it('负责人发的消息：复制、填进输入框；输入框有字时写明接在后面', () => {
    expect(actions(messageMenuModel('改一下', false))).toEqual([['copy', 'fill']])
    expect(labels(messageMenuModel('改一下', false)).fill).toBe('填入输入框')
    expect(labels(messageMenuModel('改一下', true)).fill).toBe('追加到输入框')
    expect(reasons(messageMenuModel('  ', false))).toEqual({ copy: NO_WORDS(), fill: NO_WORDS() })
    expect(reasons(messageMenuModel('  ', false, 1))).toEqual({ copy: NO_WORDS(), fill: null })
  })

  it('助手的回复：复制、复制为 Markdown', () => {
    expect(actions(replyMenuModel())).toEqual([['copy-text', 'copy-markdown']])
  })

  it('文件链接：能开的在工作面板里开，浏览器能打开的才有"打开原文件"', () => {
    const video = { state: 'file', path: 'public/a.mp4' } as const
    expect(actions(fileLinkMenuModel(video, true, true))).toEqual([['open-panel', 'open-raw'], ['copy-path']])
    const desktop = fileLinkMenuModel(video, true, true, 'darwin')
    expect(actions(desktop)).toEqual([['open-panel', 'open-raw', 'reveal-file'], ['copy-path']])
    expect(labels(desktop)['reveal-file']).toBe('在 Finder 中显示')
    expect(reasons(desktop)['open-panel']).toBeNull()
    const code = { state: 'file', path: 'src/a.tsx' } as const
    expect(reasons(fileLinkMenuModel(code, false, true))['open-panel']).toBe(NO_WINDOW_FOR_FILE())
    expect(reasons(fileLinkMenuModel(code, false, false))['open-panel']).toBe(PLUGINS_PENDING())
    const script = fileLinkMenuModel({ state: 'file', path: '打开互动网页.bat' }, false, false, 'win32')
    expect(actions(script)[0]).toEqual(['open-panel', 'reveal-file'])
    expect(labels(script)['reveal-file']).toBe('在文件资源管理器中显示')
    expect(reasons(script)['reveal-file']).toBeNull()
    expect(reasons(fileLinkMenuModel(null, false, true))['open-panel']).toBe(FILE_PENDING())
    expect(reasons(fileLinkMenuModel({ state: 'missing', path: 'x.png' }, false, true))['open-panel']).toBe(
      FILE_MISSING(),
    )
    expect(reasons(fileLinkMenuModel({ state: 'outside', path: '/etc/x.png' }, false, true))['open-panel']).toBe(
      FILE_OUTSIDE(),
    )
    expect(reasons(fileLinkMenuModel({ state: 'dir', path: 'public' }, false, true))['open-panel']).toBe(FILE_IS_DIR())
    expect(
      reasons(fileLinkMenuModel({ state: 'outside', path: '/etc/x.png' }, false, true, 'linux'))['reveal-file'],
    ).toBeTruthy()
  })

  it('视图链接和外部网址', () => {
    expect(actions(viewLinkMenuModel(null))).toEqual([['open-panel', 'open-tab'], ['copy-link']])
    expect(reasons(viewLinkMenuModel('没有这个对话'))).toEqual({
      'open-panel': '没有这个对话',
      'open-tab': null,
      'copy-link': null,
    })
    expect(actions(webLinkMenuModel())).toEqual([['open-tab'], ['copy-link']])
    expect(absoluteLink('/t/abc?tab=editor', 'http://127.0.0.1:9010')).toBe('http://127.0.0.1:9010/t/abc?tab=editor')
    expect(absoluteLink('https://example.com/a', 'http://127.0.0.1:9010')).toBe('https://example.com/a')
  })

  it('改动卡片：标题一行展开收起、撤销这一轮；做不了时写原因', () => {
    expect(actions(changesMenuModel(false, null))).toEqual([['toggle'], ['undo']])
    expect(labels(changesMenuModel(true, null)).toggle).toBe('收起')
    expect(undoBlocker(true, false, false)).toBeNull()
    expect(undoBlocker(false, true, false)).toBe(UNDO_DONE())
    expect(undoBlocker(false, false, true)).toBe(UNDO_RUNNING())
    expect(undoBlocker(false, false, false)).toBe(UNDO_NOT_LATEST())
  })

  it('改动卡片：文件一行看改动、打开现在的文件（不在了灰掉）、复制路径', () => {
    const file = { state: 'file', path: 'src/a.tsx' } as const
    const desktop = changedFileMenuModel(false, file, true, true, 'linux')
    expect(actions(desktop)).toEqual([['diff', 'open-panel', 'reveal-file'], ['copy-path']])
    expect(labels(desktop)['reveal-file']).toBe('在文件管理器中显示')
    expect(labels(changedFileMenuModel(true, file, true, true)).diff).toBe('收起改动')
    expect(reasons(changedFileMenuModel(false, { state: 'missing', path: 'a' }, false, true, 'linux'))).toMatchObject({
      'open-panel': FILE_GONE(),
      'reveal-file': FILE_GONE(),
      'copy-path': null,
    })
  })

  it('改动卡片：插件一行展开收起、打开这个插件的窗口', () => {
    expect(actions(changedPluginMenuModel('分镜', false, null))).toEqual([['toggle', 'open-plugin']])
    expect(labels(changedPluginMenuModel('分镜', false, null))['open-plugin']).toBe('打开分镜的窗口')
    expect(reasons(changedPluginMenuModel('分镜', false, '打不开'))['open-plugin']).toBe('打不开')
  })

  it('交接卡片：输入框上方的能删，发出去的能复制全文', () => {
    expect(actions(handoffMenuModel(false, true))).toEqual([['toggle'], ['remove']])
    expect(actions(handoffMenuModel(false, false))).toEqual([['toggle'], ['copy-all']])
    expect(labels(handoffMenuModel(true, false)).toggle).toBe('收起全文')
  })

  it('工作记录的一行：命令写命令、改文件写路径、工具写工具名和参数', () => {
    expect(actions(workStepMenuModel())).toEqual([['copy-step']])
    const command = {
      type: 'command',
      command: "/bin/zsh -lc 'pnpm lint'",
      output: '',
      exitCode: 0,
      status: 'completed',
    } as const
    expect(workStepText(command)).toBe('pnpm lint')
    expect(workStepTitle(command)).toBe('pnpm lint')
    const edit: WorkItem = {
      type: 'file_change',
      status: 'completed',
      changes: [
        { kind: 'update', path: 'src/a.ts', diff: '' },
        { kind: 'add', path: 'src/b.ts', diff: '' },
      ],
    }
    expect(workStepText(edit)).toBe('src/a.ts\nsrc/b.ts')
    expect(workStepTitle(edit)).toBe('a.ts、b.ts')
    const tool = {
      type: 'tool',
      name: 'storyboard/list_scenes',
      input: '{"act":1}',
      output: '',
      status: 'completed',
    } as const
    expect(workStepText(tool)).toBe('storyboard/list_scenes\n{"act":1}')
    expect(workStepText({ ...tool, input: '' })).toBe('storyboard/list_scenes')
    expect(workStepText({ type: 'file_read', tool: 'Read', target: 'src/a.ts', status: 'completed' })).toBe('src/a.ts')
  })
})
