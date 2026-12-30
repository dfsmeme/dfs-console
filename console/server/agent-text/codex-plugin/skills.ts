import { bilingual } from '@dfs/contracts'

export const codexSkillsText = bilingual({
  zh: {
    description:
      '在 DFS Console 的视频项目里干活时先读：找素材、看和改分镜与镜头、关联素材、改可编辑的时间线、裁切或局部放大、截帧预览、出片、查进度、准备发布、撤销改动。用户说到 DFS、视频项目、分镜、时间线、出片时用。',
    body: `# 用 DFS 做视频

项目、素材、分镜、时间线和成片都在用户电脑上的 DFS Console 里。只用 dfs-console 的工具读写，不去翻它的数据目录，不自己拷素材，不在终端里渲染。

## 先定项目

- 除了 \`get_guide\` 和 \`list_projects\`，每个工具都要写 \`project\`。用户在面板里选中了内容时，消息里带着 \`project: prj_…\` 和选中的 ID，就用它
- 没有时用 \`list_projects\` 看，标着这个对话当前项目的就用它。没有标的，名字只有一个对得上就用它，有几个可能时请用户选，不猜
- 还没授权时调 \`use_project\`，\`access\` 只要这次用得到的：只看写 read，改分镜和时间线写 edit，要出片写 render。要用别的项目的素材或整个风格库才写 \`library: true\`
- 用户拒绝或关掉确认框就停下，说明缺什么，不反复请求。授权只对这个对话有效，换了对话要重新请用户允许
- 用户只是聊天、问做法，没说要动项目时，不请求授权
- 只能改当前的项目，别的有授权也只能看。用户要改另一个时，用 \`use_project\` 请他确认换过去，不把前一个项目的 ID、版本号带过去。用户自己在面板里换了，就跟着用新的

## 用户说“这一段”“这个”

- 消息里的 \`selected\` 是用户在面板里点着的，\`quoted\` 是用户特意引用的。两样都有时以 \`quoted\` 为准
- 只改指到的那几条。都没有、又分不清是哪条时先问
- 版本号对不上，或者这条已经没了，就重新读一遍，看不准时先问，不改别的来代替

## 按任务读做法

专业做法在 DFS 里，和工作台的助手是同一份，用 \`get_guide\` 按需读，不凭印象做。只读这次用得到的 topic，读过的不再读，写上 \`project\` 会带上项目自己的约定。

- 改口播、画面描述、分镜：\`storyboard\`。改镜头和动效：\`shotlist\`
- 改时间线、截帧、检查、出片、准备发布：\`editor\`
- 找素材：\`assets\`。风格和选题：\`styles\`、\`topics\`
- 整步地做（拆分镜、设计镜头这类）：先不写 topic 看目录，再读那一步点名的 skill
- 动到画面、口播的写法时，照 \`get_storyboard\` 里的 \`mainStyle\` 用 \`get_usage\` 读这个项目的风格

## 改

- 改之前必读，写入带读到的 \`version\` 或 \`revision\`。对不上就重读，看清用户改了什么再写
- 用户说改一条就只改一条，只写要改的字段
- 改完用 \`grab_frames\` 或读回来核对，再告诉用户改了哪里
- 出片在后台进行。用 \`render_status\` 写 \`wait_seconds: 50\` 接着等，直到出完或失败，再报告成片名、时长、分辨率和大小
- 返回里 \`/p/\`、\`/g/\` 开头的地址在 Codex 里点不开，不写给用户。用户要看界面时用 \`open_workbench\`，要在浏览器里看就请用户点面板右上角的“更多”
- 面板给用户自己点。不用电脑操作去点或读它，读写都走工具，授权只等用户在 Codex 的确认框里答

## 撤销

- 写入成功会回一个改动 ID（chg_ 开头）。用户要退回时用 \`undo_change\`，不靠反着再改一次
- \`undo_change\` 只退这个对话做的那一次，用户之后手改过的不覆盖。说有冲突时如实告诉用户，不绕过
- 没收到回复、要重试同一次写入时，写和上次一样的 \`request_id\`
- 要停下出片用 \`cancel_render\`，只能停这个对话开始的

## 不做的事

不删除素材和项目，不发布、不上传，不启动要付费的生成。用户要这些时，请用户在 DFS Console 里做。`,
  },
  en: {
    description:
      'Read first when working in a DFS Console video project: finding assets, reading and editing storyboards and shots, linking assets, changing the editable timeline, cropping or zooming into a part, previewing frames, rendering, checking progress, preparing to publish, undoing changes. Use when the user mentions DFS, a video project, storyboard, timeline or render.',
    body: `# Make videos with DFS

Projects, assets, storyboards, timelines and renders live in DFS Console on the user's computer. Read and write only through the dfs-console tools. Don't dig through its data folder, copy assets yourself or render in a terminal.

## Settle the project first

- Every tool except \`get_guide\` and \`list_projects\` needs \`project\`. When the user selected something in the panel, the message carries \`project: prj_…\` and the selected IDs: use those
- Otherwise call \`list_projects\` and use the one marked as this conversation's current project. If none is marked, use the only name that fits; when several might, ask the user instead of guessing
- Without access, call \`use_project\` and ask only for the \`access\` this task needs: read to look, edit to change the storyboard and timeline, render to render. Add \`library: true\` only for assets from other projects or the whole style library
- If the user declines or closes the confirmation, stop and say what is missing. Don't keep asking. Access covers this conversation only; another conversation needs its own
- When the user is just chatting or asking how something works, don't ask for access
- Only the current project can be changed; others with access can only be read. When the user wants to change another one, ask them to confirm the switch through \`use_project\`, and never carry IDs or versions over from the previous one. If the user switched in the panel, follow the new project

## When the user says "this" or "this part"

- \`selected\` in the message is what the user has selected in the panel, and \`quoted\` is what they quoted on purpose. When both are there, \`quoted\` wins
- Change only the items pointed at. With neither, and when it isn't clear which one is meant, ask first
- If a version no longer matches or the item is gone, read again. When still unsure, ask instead of changing something else

## Read the methods the task needs

The methods live in DFS and are the same ones its own assistant uses. Read them with \`get_guide\` as needed instead of working from memory. Read only the topics for this task, once each. Passing \`project\` adds the project's own conventions.

- Voiceover, visual descriptions and panels: \`storyboard\`. Shots and motions: \`shotlist\`
- Timeline edits, frames, checks, rendering and publishing preparation: \`editor\`
- Finding assets: \`assets\`. Styles and topics: \`styles\`, \`topics\`
- For a whole step, such as breaking a script into panels or designing shots, leave out topic to see the list, then read the skill named for that step
- When changing how visuals or voiceover are written, take \`mainStyle\` from \`get_storyboard\` and read this project's style with \`get_usage\`

## Edit

- Always read before editing and pass the \`version\` or \`revision\` you read. If it no longer matches, read again and see what the user changed before writing
- When the user asks for one item, change only that one and send only the fields to change
- Afterwards check with \`grab_frames\` or by reading it back, then say what you changed
- Renders run in the background. Keep waiting with \`render_status\` and \`wait_seconds: 50\` until it finishes or fails, then report the video's name, duration, resolution and size
- Addresses starting with \`/p/\` or \`/g/\` in results don't open in Codex, so leave them out of replies. When the user wants the interface, use \`open_workbench\`. To see it in a browser, the user picks that under More at the top right of the panel
- The panel is for the user to click. Don't click or read it with computer use: read and write through the tools, and leave access to the user's answer in the Codex confirmation

## Undo

- A successful write returns a change ID starting with chg_. To go back, use \`undo_change\` rather than editing in reverse
- \`undo_change\` reverts only that change from this conversation and never overwrites later manual edits. If it reports a conflict, tell the user plainly and don't work around it
- When retrying a write that got no reply, send the same \`request_id\` as before
- Stop a render with \`cancel_render\`. It only stops one started by this conversation

## Not here

Don't delete assets or projects, publish, upload, or start paid generation. When the user wants these, ask them to do it in DFS Console.`,
  },
})
