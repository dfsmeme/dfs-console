# 第三方代码声明

## T3 Code

来源：https://github.com/pingdotgg/t3code （提交 8cf97b5），MIT 许可。下列文件从 T3 Code 搬来后改写：去掉 Effect 和多语言，界面文字换成中文，颜色换成本仓库的主题变量，按本仓库的写法约定重排；界面部件后来换成了 coss ui 的组件（`decisions/0037`，coss ui 的许可在 `web/src/components/ui/LICENSE-coss`），排布和逻辑仍出自这些文件。

| 本仓库 | 原文件 |
|---|---|
| `web/src/components/chat/runtime-mode-config.ts` | `apps/web/src/components/chat/runtimeModeConfig.ts` |
| `web/src/components/chat/markdown-stream-blocks.ts` | `apps/web/src/components/chat/markdownStreamBlocks.ts` |
| `web/src/components/chat/approval-actions.tsx` | `apps/web/src/components/chat/ComposerPendingApprovalActions.tsx` |
| `web/src/components/chat/shell-command-block.tsx` | `apps/web/src/components/chat/ShellCommandBlock.tsx` |
| `web/src/components/chat/diff-stat-label.tsx` | `apps/web/src/components/chat/DiffStatLabel.tsx` |
| `web/src/components/chat/composer-footer-layout.ts` | `apps/web/src/components/composerFooterLayout.ts` |
| `web/src/components/chat/composer-control.tsx` | `apps/web/src/components/chat/ComposerControl.tsx` |
| `web/src/components/chat/composer-permissions.tsx` | `apps/web/src/components/chat/ComposerFooterControls.tsx`（`ComposerFooterModeControls`、`ComposerPermissionsSection`）、`ComposerModelEffort.tsx`（`PermissionsMenu`）、`composerEventScope.ts`（`focusCheckedPermission`） |
| `web/src/components/chat/composer-model-effort.tsx` | `apps/web/src/components/chat/ComposerModelEffort.tsx`（推理强度一列、`SpeedControl`、`UltracodeControl`、`ComposerPickerFooter`、`describeComposerEffort`）、`EffortGlyph.tsx`（`FastBolt`）；去掉选项菜单、Ultrathink、效果条，强度只写字 |
| `web/src/components/chat/model-picker-content.tsx` | `apps/web/src/components/chat/ModelPickerContent.tsx`（搜索、列表、键盘、⌘ 数字快捷键）、`ModelPickerSidebar.tsx`、`ModelListRow.tsx`；去掉一次选几个模型、旧模型折叠、虚拟列表、provider 的设置入口 |
| `web/src/components/chat/composer.tsx` | `apps/web/src/components/chat/ChatComposer.tsx`、`ComposerSurface.tsx`、`ComposerPrimaryActions.tsx` |
| `web/src/components/chat/provider-model-picker.tsx` | `apps/web/src/components/chat/ProviderModelPicker.tsx`（按钮、弹出层里并排的三块和底下一条、选完模型焦点到推理强度）、`ComposerControlsBar.tsx`（按钮上的强度、闪电、Ultracode 图标） |
| `web/src/lib/model-picker.ts` | `apps/web/src/components/chat/ModelPickerContent.tsx`（每一列列哪些模型、初始那一列、锁定 provider、切 provider 的快捷键）、`apps/web/src/modelOrdering.ts` |
| `shared/model-traits.ts` | `apps/server/src/provider/CodexProvider.ts`（`REASONING_EFFORT_LABELS` 的档）、`ClaudeModelCatalog.ts`（`CLAUDE_EFFORT_LEVELS` 的顺序） |
| `server/agents/claude-models.ts` | `apps/server/src/provider/model-manifest.json`（Claude 各模型的默认推理强度和别名）、`ClaudeModelCatalog.ts`（`stripClaudeBackendDecoration`、带日期的模型 ID） |
| `server/agents/codex.ts` 的 `codexModelOption`、`codexFastTier` | `apps/server/src/provider/CodexProvider.ts`（`mapCodexModelCapabilities`：推理强度、快速档）、`codexModelOptions.ts` |
| `server/agents/claude.ts` 的 `claudeTraitOptions`、`claudeTraitFlags` | `apps/server/src/claudeModelOptions.ts`、`orchestration-v2/Adapters/ClaudeAdapterV2.ts`（`claudeLiveSelectionFlagSettings`） |
| `web/src/components/chat/provider-icons.tsx` | `apps/web/src/components/Icons.tsx`（`OpenAI`、`ClaudeAI`） |
| `web/src/components/chat/provider-icons.tsx` 的 `AntigravityIcon` | `apps/marketing/public/harnesses/antigravity.svg`，出自 lobe-icons（https://github.com/lobehub/lobe-icons ，MIT）；`apps/web/src/components/Icons.tsx` 的 `AntigravityIcon` 是同一个标志的 PNG。滤镜只留模糊一步，遮罩和滤镜的 id 用 `useId` 生成 |
| `web/src/components/chat/work-log.tsx` | `apps/web/src/components/chat/WorkLog.tsx` |
| `web/src/components/chat/markdown.tsx` 的表格、`web/src/index.css` 的 `.markdown` 表格样式 | `apps/web/src/components/chat/MarkdownTable.tsx`（表格放进两头渐隐的 `ScrollArea`，去掉复制菜单）、`apps/web/src/index.css`（`.chat-markdown table` 一段：只有行分隔线、首尾列贴着正文、顶端对齐、长格子封顶 24rem） |
| `web/src/components/chat/thread-timeline.tsx` | `apps/web/src/components/chat/MessagesTimeline.tsx`、`TimelineUserMessageRow.tsx`、`TimelineWorkGroupRows.tsx`、`TimelinePendingApprovalRow.tsx` |
| `web/src/components/chat/turn-changes.tsx` | `apps/web/src/components/chat/ChangedFilesTree.tsx` |
| `web/src/components/chat/thread-switcher.tsx` | `apps/web/src/components/sidebar/SidebarThreadRow.tsx`、`Sidebar.logic.ts`（状态点） |
| `web/src/lib/file-drop.ts`、`web/src/components/chat/file-drop-zone.tsx` | `apps/web/src/components/chat/workspaceFileDrop.ts`（只接带文件的拖放、拆出文件和文件夹、在区域里移动不算离开）、`folderDrop.ts`（`resolveLocalFilePath`） |
| `web/src/lib/timeline-rows.ts` | `apps/web/src/components/chat/MessagesTimeline.logic.ts`（一轮结束后的折叠） |
| `web/src/components/settings/settings-layout.tsx` | `apps/web/src/components/settings/settingsLayout.tsx`（`SettingsSection`、`SettingsRow`、`SettingResetButton`、`SettingsPageContainer`，去掉搜索、作用范围和继承）、`SettingsGroup.tsx` |
| `web/src/components/settings/settings-nav.tsx` | `apps/web/src/components/settings/SettingsSidebarNav.tsx`、`settingsSectionNavigation.ts`（分组和键盘导航参照 7e868f302；去掉搜索，窄屏改成分区列表） |
| `web/src/components/settings/devices-settings.tsx` | `apps/web/src/components/settings/AuthorizedClientsSettings.tsx`（`ConnectedClientListRow`） |
| `web/src/pages/settings-page.tsx` | `apps/web/src/routes/_chat.settings.tsx`、`components/settings/SettingsBreadcrumb.tsx`、`components/WorkspaceBreadcrumb.tsx`、`components/WorkspacePageContainer.tsx` |
| `web/src/components/projects/palette.tsx` | `apps/web/src/components/ui/command.tsx`、`CommandPaletteContent.tsx`、`ui/dialog-styles.ts`（命令面板的外框、输入框、行、底栏的快捷键提示） |
| `web/src/components/projects/add-project-dialog.tsx` | `apps/web/src/components/CommandPalette.tsx`（添加项目的入口、浏览目录的键盘：方向键、Enter、修饰键加 Enter、Tab、Backspace）、`CommandPalette.logic.ts`（`buildBrowseGroups`） |
| `web/src/components/projects/new-project-view.tsx` | `apps/web/src/components/CommandPaletteAddProject.tsx`（`CommandPaletteSubmitButton`、`NewProjectSummary`） |
| `web/src/pages/projects-page.tsx` 里的 `NoProjectsHero` | `apps/web/src/components/NoProjectsHero.tsx` |
| `web/src/lib/browse-path.ts` | `packages/client-runtime/src/state/projects.ts`（浏览路径的拆分和上一级，只留 Unix 路径）、`state/filesystem.ts`（`filterFilesystemBrowseEntries`、`getFilesystemBrowseTabCompletion`）、`packages/shared/src/searchRanking.ts`（`scoreQueryMatch`、`scoreSubsequenceMatch`） |
| `server/browse.ts` | `apps/server/src/workspace/WorkspaceEntries.ts`（`browse`） |
| `web/src/components/settings/setting-field.tsx` 里的选项输入 | `apps/web/src/components/settings/AppearanceSettingsPanel.tsx`（设置行里的 `Select`） |
| `web/src/components/settings/provider-settings.tsx`、`provider-updates.tsx` | `apps/web/src/components/settings/ProviderSettingsPanel.tsx`（列表和编辑两栏、刷新和上次检查）、`ProviderInstanceCard.tsx`（列表行、状态、版本提示的弹层、运行设置和模型分组；去掉多实例、显示名、项目覆盖、登录、管理员策略）、`apps/web/src/components/ProviderUpdatesAction.tsx`（全部更新） |
| `web/src/components/settings/provider-status.ts` | `apps/web/src/components/settings/providerStatus.ts` |
| `web/src/components/settings/provider-environment.tsx` | `apps/web/src/components/settings/ProviderInstanceCard.tsx`（`ProviderEnvironmentSection`）、`SecretSourceInput.tsx`（只留敏感/明文开关，不接密钥服务） |
| `web/src/components/settings/provider-models.tsx` | `apps/web/src/components/settings/ProviderModelsSection.tsx`、`CustomModelEditor.tsx`（只留显示的名字，不编辑模型选项） |
| `web/src/components/settings/accent-color-picker.tsx` | `apps/web/src/components/settings/ProviderAccentColorPicker.tsx` |
| `web/src/components/settings/color-picker.tsx` | `apps/web/src/components/ui/color-picker.tsx` |
| `web/src/components/settings/redacted-text.tsx` | `apps/web/src/components/settings/RedactedSensitiveText.tsx` |
| `web/src/components/settings/draft-input.tsx` | `apps/web/src/components/ui/draft-input.tsx`（回车或离开时提交，Esc 放弃） |
| `web/src/lib/color.ts` | `apps/web/src/lib/color.ts`；`normalizeAccentColor` 来自 `packages/client-runtime/src/state/providerInstanceDisplay.ts` |
| `web/src/components/chat/provider-icons.tsx` 里的强调色角标 | `apps/web/src/components/chat/ProviderInstanceIcon.tsx`、`packages/client-runtime/src/state/providerInstanceDisplay.ts`（`providerAccentForegroundColor`） |
| `shared/provider-models.ts` | `apps/web/src/components/settings/ProviderModelsSection.tsx`（`groupModelsForDisplay`、全部显示/隐藏）、`apps/web/src/modelOrdering.ts` |
| `server/agents/maintenance.ts` | `packages/provider-core/src/server/maintenanceResolver.ts`（按安装路径选更新命令、最新版本、版本提示）、`apps/server/src/provider/Drivers/ClaudeMaintenance.ts`、`CodexDriver.ts`（官方安装脚本的判断和发布渠道） |
| `server/agents/updates.ts` | `apps/server/src/provider/providerMaintenanceRunner.ts`（执行更新命令、进度行、失败原因） |
| `server/agents/cli-args.ts` | `packages/shared/src/cliArgs.ts` |
| `server/agents/pi-extension.ts` 的批准判断 | `packages/provider-pi/src/server/mcpExtensionSource.ts`（`tool_call` 里按权限模式放行、自带只读工具按 `sourceInfo` 认、`isWorkspaceEdit` 判断改的是不是工作区里的文件；提交 7e868f302） |
| `server/agents/session-config.ts` 的环境合并 | `packages/provider-core/src/server/instanceEnvironment.ts` |
| `server/secrets.ts`、`server/provider-settings.ts` 的敏感值 | `apps/server/src/auth/ServerSecretStore.ts`、`apps/server/src/settingsSecrets.ts`（敏感值单独存、0600、不回给页面） |

`web/src/components/chat/provider-icons.tsx` 的 `PiIcon` 不出自 T3 Code：路径取自 Pi 官网的 https://pi.dev/favicon.svg （Orca 的 `agent-icon-glyphs.tsx` 用的同一份），只用来标明这个 provider 是 Pi。

```
MIT License

Copyright (c) 2026 T3 Tools Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
