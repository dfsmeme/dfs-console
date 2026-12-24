import { bilingual } from '@dfs/contracts'

export const codexSkillsText = bilingual({
  zh: {
    video: {
      description:
        '在 DFS Console 的视频项目里干活时先读：找素材、看和改分镜、关联素材、改可编辑的时间线、裁切或局部放大、截帧预览、出片、查进度、撤销改动。用户说到 DFS、视频项目、分镜、时间线、出片时用。',
      body: `# 用 DFS 做视频

项目、素材、分镜、时间线和成片都在用户电脑上的 DFS Console 里。只用 dfs-console 的工具读写，不去翻它的数据目录，不自己拷素材，不在终端里渲染。

## 先定项目

- 每个工具都要写 \`project\`。用户在面板里选中了内容时，消息里带着 \`project: prj_…\` 和选中的 ID，就用它
- 没有时用 \`list_projects\` 看名字。只有一个对得上就用它，有几个可能时请用户选，不猜
- 还没授权时调 \`use_project\`，\`access\` 只要这次用得到的：只看写 read，改分镜和时间线写 edit，要出片写 render。要用别的项目的素材或风格库才写 \`library: true\`
- 用户拒绝或关掉确认框就停下，说明缺什么，不反复请求。授权只对这个对话有效，换了对话要重新请用户允许
- 用户只是聊天、问做法，没说要动项目时，不请求授权
- 换项目时写新的 \`project\`，不把前一个项目的 ID、版本号带过去

## 做一条完整的改动

按需要做，不必每步都走。改之前必读，写入带读到的 \`version\` 或 \`revision\`，对不上就重读，看清用户改了什么再写。

1. 找素材：\`find_assets\` 默认只查这个项目。用 \`look_at_asset\` 看画面，长录屏先粗看再缩小时间，确定起止秒数
2. 读分镜：\`get_storyboard\` 看整份，\`get_panels\` 读要改的那一条
3. 改分镜：用户说改一条就只改一条。\`update_panel\` 只写要改的字段。关联素材用 \`link_material\`，或在 \`materials\` 里写 \`ref: "asset:<素材 ID>"\`，留下的素材带着原来的 id
4. 改时间线：先读 skill『dfs-timeline』
5. 看效果：\`grab_frames\` 截改过的几刻，自己看画面对不对，再给用户看。量字幕、响度、遮挡用 \`check_video\`
6. 出片：用户要成片时才 \`render\`。它在后台出，马上返回。用 \`render_status\` 写 \`wait_seconds: 50\` 接着等，直到出完或失败，再报告成片名、时长、分辨率和大小，成片在 DFS 的剪辑和素材库里都能看
- 返回里 \`/p/\`、\`/g/\` 开头的地址在 Codex 里点不开，不写给用户。用户要看界面时用 \`open_workbench\`，要在浏览器里看就请用户点面板右上角的“更多”
- 面板给用户自己点。不用电脑操作去点或读它，读写都走工具，授权只等用户在 Codex 的确认框里答

## 改动和撤销

- 写入成功会回一个改动 ID（chg_ 开头）。用户要退回时用 \`undo_change\`，不靠反着再改一次
- \`undo_change\` 只退这个对话做的那一次，用户之后手改过的不覆盖。说有冲突时如实告诉用户，不绕过
- 没收到回复、要重试同一次写入时，写和上次一样的 \`request_id\`
- 要停下出片用 \`cancel_render\`，只能停这个对话开始的

## 不做的事

- 不删除素材和项目，不发布、不上传，不启动要付费的生成。用户要这些时，请用户在 DFS Console 里做
- 发布准备（标题、文案、话题）先读 skill『dfs-publishing』`,
    },
    timeline: {
      description:
        '改 DFS 视频项目的时间线图层时先读：铺初剪、放素材、裁切、局部放大、字幕、挪动、切开，和 get_edit、edit_layers 的写法。',
      body: `# 改 DFS 的时间线

时间线是一份图层文件，用户也在界面里手改。先读 skill『dfs-video』定好项目。

## 读和写

- 先 \`get_edit\`，拿 \`revision\` 和现有图层。还没有图层、分镜已经有了时，用 \`start_edit\` 铺初剪，再照它列出的「还要处理」补
- \`edit_layers\` 带上 \`revision\`，只写要改的字段。用户调过的时间、位置照现在的值留着
- 新素材先用 \`add_asset\` 加进项目，\`src\` 写它返回的、相对 index.html 的路径
- 说时间线用不了（工程不是网页工程）时，告诉用户，不换别的办法硬改

## 图层

时间按秒，位置和大小按画布像素。\`put\` 新建或改一层，新的要写 \`kind\`、\`start\`、\`duration\`。

- \`video\`：\`src\`、\`from\`（从素材第几秒起）、\`speed\`、\`volume\`、\`fit\`、\`crop\`
- \`image\`：\`src\`、\`fit\`、\`crop\`
- \`audio\`：\`src\`、\`from\`、\`speed\`、\`volume\`
- \`text\`：\`text\`、\`size\`、\`color\`、\`bold\`、\`align\`、\`outline\`、\`background\`
- 除 \`audio\` 外都有 \`box\`，不写是整个画面。都能写 \`fadeIn\`、\`fadeOut\`

## 裁切和局部放大

- \`crop\` 是从素材里取的那一块，\`x\`、\`y\`、\`width\`、\`height\` 都按素材宽高写 0 到 1。取出来的那块再放进 \`box\`
- 放大看清一处：先 \`look_at_asset\` 或 \`grab_frames\` 看准位置，再取小一点的 \`crop\`。例如看清左上角四分之一：

\`\`\`json
{ "op": "put", "layer": { "id": "screen-1", "crop": { "x": 0, "y": 0, "width": 0.5, "height": 0.5 } } }
\`\`\`

- 只放大其中几秒：用 \`split\` 在起止两处切开，只改中间那段的 \`crop\`
- 掐头去尾：改 \`from\`、\`start\`、\`duration\`。后面的一起往前挪用 \`shift\`
- 要回到整个素材，写 \`"crop": null\`

## 改完

用 \`grab_frames\` 截改动段的开头、中间、结尾，确认放大的地方对、字没被挡。回复里写改了哪个图层、第几秒到第几秒。`,
    },
    publishing: {
      description: '给 DFS 出好的成片准备标题、发布文案、话题和平台活动时先读。只做准备，不发布。',
      body: `# 准备发布

成片出好以后做。先读 skill『dfs-video』定好项目。

- 先 \`publishing_context\`，看成片画面、商单要求、大纲和口播稿。没有商单或稿件时按成片内容写
- 用 \`save_publishing\` 存至少 10 组发布备选。标题角度要有差别，只写成片里有的事实，商单要求的说法和合作说明照写
- 平台活动和推荐话题要当场打开平台或主办方的官方页面核对，抄一句原文作依据。核不到的不存，在回复里说明
- 只存下来给用户挑。不登录平台、不发布、不报名`,
    },
  },
  en: {
    video: {
      description:
        'Read first when working in a DFS Console video project: finding assets, reading and editing storyboards, linking assets, changing the editable timeline, cropping or zooming into a part, previewing frames, rendering, checking progress, undoing changes. Use when the user mentions DFS, a video project, storyboard, timeline or render.',
      body: `# Make videos with DFS

Projects, assets, storyboards, timelines and renders live in DFS Console on the user's computer. Read and write only through the dfs-console tools. Don't dig through its data folder, copy assets yourself or render in a terminal.

## Settle the project first

- Every tool needs \`project\`. When the user selected something in the panel, the message carries \`project: prj_…\` and the selected IDs: use those
- Otherwise check the names with \`list_projects\`. Use the only one that fits; when several might, ask the user instead of guessing
- Without access, call \`use_project\` and ask only for the \`access\` this task needs: read to look, edit to change the storyboard and timeline, render to render. Add \`library: true\` only for assets from other projects or the style library
- If the user declines or closes the confirmation, stop and say what is missing. Don't keep asking. Access covers this conversation only; another conversation needs its own
- When the user is just chatting or asking how something works, don't ask for access
- To switch projects, pass the new \`project\`. Never carry IDs or versions over from the previous one

## Carry a change through

Do the steps the task needs, not all of them. Always read before editing and pass the \`version\` or \`revision\` you read. If it no longer matches, read again and see what the user changed before writing.

1. Find assets: \`find_assets\` searches this project by default. Look with \`look_at_asset\`; for long recordings, scan first, then narrow down to exact start and end seconds
2. Read the storyboard: \`get_storyboard\` for the whole, \`get_panels\` for the panel to change
3. Edit the storyboard: when the user asks for one panel, change only that one. \`update_panel\` takes only the fields to change. Link an asset with \`link_material\`, or with \`ref: "asset:<asset ID>"\` in \`materials\`, keeping the ids of materials that stay
4. Edit the timeline: read the "dfs-timeline" skill first
5. Check the result: \`grab_frames\` at the moments you changed, look at them yourself, then show the user. Measure captions, loudness and covered areas with \`check_video\`
6. Render: \`render\` only when the user wants a video. It runs in the background and returns at once. Keep waiting with \`render_status\` and \`wait_seconds: 50\` until it finishes or fails, then report the video's name, duration, resolution and size. It shows up in the DFS editor and asset library
- Addresses starting with \`/p/\` or \`/g/\` in results don't open in Codex, so leave them out of replies. When the user wants the interface, use \`open_workbench\`. To see it in a browser, the user picks that under More at the top right of the panel
- The panel is for the user to click. Don't click or read it with computer use: read and write through the tools, and leave access to the user's answer in the Codex confirmation

## Changes and undo

- A successful write returns a change ID starting with chg_. To go back, use \`undo_change\` rather than editing in reverse
- \`undo_change\` reverts only that change from this conversation and never overwrites later manual edits. If it reports a conflict, tell the user plainly and don't work around it
- When retrying a write that got no reply, send the same \`request_id\` as before
- Stop a render with \`cancel_render\`. It only stops one started by this conversation

## Not here

- Don't delete assets or projects, publish, upload, or start paid generation. When the user wants these, ask them to do it in DFS Console
- For titles, captions and hashtags, read the "dfs-publishing" skill first`,
    },
    timeline: {
      description:
        'Read first when editing the timeline layers of a DFS video project: rough cuts, placing assets, cropping, zooming into a part, captions, moving and splitting, and how to write get_edit and edit_layers.',
      body: `# Edit the DFS timeline

The timeline is one layer file that the user also edits by hand in the interface. Settle the project with the "dfs-video" skill first.

## Read and write

- Start with \`get_edit\` for the \`revision\` and current layers. When there are no layers yet but there is a storyboard, build a rough cut with \`start_edit\`, then fill in what it lists as still to do
- Pass \`revision\` to \`edit_layers\` and only the fields to change. Keep the times and positions the user adjusted
- Add a new asset to the project with \`add_asset\` first. For \`src\`, use the path it returns relative to index.html
- If the timeline isn't available (not a web project), tell the user. Don't force the change some other way

## Layers

Times are in seconds, positions and sizes in canvas pixels. \`put\` creates or changes a layer; a new one needs \`kind\`, \`start\` and \`duration\`.

- \`video\`: \`src\`, \`from\` (seconds into the asset), \`speed\`, \`volume\`, \`fit\`, \`crop\`
- \`image\`: \`src\`, \`fit\`, \`crop\`
- \`audio\`: \`src\`, \`from\`, \`speed\`, \`volume\`
- \`text\`: \`text\`, \`size\`, \`color\`, \`bold\`, \`align\`, \`outline\`, \`background\`
- All but \`audio\` have \`box\`; leaving it out fills the canvas. All take \`fadeIn\` and \`fadeOut\`

## Crop and zoom into a part

- \`crop\` is the part taken from the asset, with \`x\`, \`y\`, \`width\` and \`height\` as 0 to 1 of the asset's size. That part is then placed in \`box\`
- To make one spot readable, find it with \`look_at_asset\` or \`grab_frames\`, then take a smaller \`crop\`. For example, the top-left quarter:

\`\`\`json
{ "op": "put", "layer": { "id": "screen-1", "crop": { "x": 0, "y": 0, "width": 0.5, "height": 0.5 } } }
\`\`\`

- To zoom for a few seconds only, \`split\` at both ends and change the \`crop\` of the middle piece
- To trim the ends, change \`from\`, \`start\` and \`duration\`. Pull everything after it forward with \`shift\`
- To go back to the whole asset, write \`"crop": null\`

## Afterwards

Use \`grab_frames\` at the start, middle and end of the changed part. Check that the zoom lands on the right spot and no text is covered. In your reply, name the layer and the seconds you changed.`,
    },
    publishing: {
      description:
        'Read first when preparing titles, captions, hashtags and platform campaigns for a finished DFS render. Preparation only, no publishing.',
      body: `# Prepare to publish

Do this once the video is rendered. Settle the project with the "dfs-video" skill first.

- Start with \`publishing_context\` for frames of the video, sponsor requirements, the outline and the script. Without a sponsor or script, write from the video itself
- Save at least 10 options with \`save_publishing\`. Vary the angle of the titles, state only facts shown in the video, and keep the sponsor's required wording and disclosure
- Check campaigns and recommended hashtags on the official page of the platform or organizer right then, and quote one sentence as evidence. Leave out what you can't verify and say so in your reply
- Only save them for the user to pick. Don't sign in to platforms, publish or enter campaigns`,
    },
  },
})
