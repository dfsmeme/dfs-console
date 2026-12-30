import { bilingual } from '@dfs/contracts'

export const codexToolsText = bilingual({
  zh: {
    project: 'DFS 项目 ID，prj_ 开头，来自 list_projects 或 use_project。每次都要写，不会沿用上一次的',
    requestId: '可不写。给这次改动起的编号，没收到回复要重试时原样再给一次，不会做两遍',
    findAssets:
      '按名字、种类、来源、时长、转写、收藏和合集查素材，最新传的在前。默认只查这个项目的素材；scope 写 library 查整个素材库，要用户在授权时一起允许。每行一个：ID | 名字 | 相对路径（如有） | 种类 | 时长 | 宽×高。详情用 get_asset 看，画面用 look_at_asset 看',
    assetScope: 'project 只查这个项目（默认），library 查整个素材库',
    getTopic: '读这个项目选定的选题大纲、商单要求（brief）和已采用的资料，只读',
    getGuide:
      '读 DFS 的专业做法和标准，和工作台助手用的是同一份。动手前按任务读一个 topic，一个对话里读过的不必再读。不写 topic 给通用规矩和目录。读它不用授权。写了 project 会带上这个项目自己的约定和它的工程的做法，要先有这个项目的授权',
    guideTopic:
      '不写是通用规矩和目录。插件名：storyboard 分镜和风格的规矩、shotlist 镜头和动效、editor 剪辑、出片、检查和发布准备、assets 找素材、styles 风格、topics 选题。也可以写目录里的 skill 名',
    guideProject: '可不写。已授权的 DFS 项目 ID',
    listProjects:
      '列出这台电脑上 DFS 的项目：名字、ID、这个对话有没有授权，以及哪个是这个对话当前的项目。只有名字和 ID，项目里的内容要先用 use_project 让用户允许',
    useProject:
      '请用户允许这个 Codex 对话使用一个 DFS 项目。会弹出确认，由用户选项目和权限。一个对话只改当前的项目，请求 edit 或 render 时用户同意就换到这个项目。不写 project 时让用户自己挑。已经允许过就直接返回。用户拒绝后不要自己再问',
    askedProject: '想用的项目 ID。不写时让用户在确认框里选',
    access: '要用到的最高权限：read 只看，edit 能改分镜和时间线，render 还能出片。按这次要做的事写，不多要',
    library: '用户要从别的项目或整个素材库里找素材、看风格库时写 true',
    releaseProject: '收回这个对话对一个项目的授权。用户说不用了、换项目或做完时用',
    listChanges: '列出这个对话在项目里做过的改动，新的在前：改动 ID、工具、对象、时间、撤销没有',
    undoChange:
      '撤销这个对话做的一次改动，不写 change 就撤最近一次。只退这一次改的地方，用户之后手改过的不覆盖，有重叠时请用户确认或停下说明',
    change: '改动 ID，chg_ 开头，来自改动的结果或 list_changes',
    titles: {
      getGuide: '读 DFS 的做法',
      listProjects: '看 DFS 项目',
      useProject: '请求使用 DFS 项目',
      releaseProject: '收回项目授权',
      listChanges: '看做过的改动',
      undoChange: '撤销改动',
    },
    instructions:
      'DFS Console 管视频项目、素材、分镜、时间线和出片。做视频时先读 skill『dfs-video』，专业做法用 get_guide 按需读。每个工具都要写 project，没有授权先用 use_project 请用户允许。改之前先读，照读到的版本写。返回里 /p/、/g/ 开头的地址在 Codex 里点不开，不要写给用户，要看界面用 open_workbench。面板给用户自己点，不用电脑操作去点或读它。',
    noThread: '认不出是哪个 Codex 对话，不能授权项目。请更新 Codex 后重试，界面仍可以用 open_workbench 打开',
    badVersion: 'DFS Console 换过版本，请重开这个 Codex 对话再试',
    noProject: (id: string) => `没有这个项目：${id}。用 list_projects 看有哪些`,
    noAccess: (name: string) => `用户还没有允许这个对话使用「${name}」。先用 use_project 请用户允许`,
    needScope: (name: string, scope: string) =>
      `这个对话对「${name}」的权限不够，要 ${scope}。用 use_project 请用户放开`,
    needLibrary:
      '这次授权只包括这个项目自己的素材和它用的风格。要用整个素材库或风格库，用 use_project 并写 library: true 请用户允许',
    otherAsset: (id: string) =>
      `素材 ${id} 不在这个项目里，或者找不到。要用整个素材库里的，用 use_project 并写 library: true 请用户允许`,
    remoteAsset: '只能用这台电脑上的素材',
    unknownTool: (name: string) => `没有这个工具：${name}`,
    badArguments: '参数不对',
    notRunning: (plugin: string) => `「${plugin}」没有启动，请在 DFS 里看原因`,
    toolFailed: (reason: string) => `工具没有做成：${reason}`,
    changed: (id: string) => `改动 ID：${id}，要撤销用 undo_change`,
    changedFiles: (id: string, files: string) => `改动 ID：${id}，要撤销用 undo_change。改了 ${files}`,
    noUndo: '这次改动不能用 undo_change 撤销，要退回请用户在 DFS 里操作',
    noSnapshot: (reason: string) => `没有记下改动前的样子，这次不能撤销：${reason}`,
    changedMeanwhile: '写入的同时项目里的文件还有别的改动，分不清哪些是这一次的',
    noChanges: '这个对话在这个项目里还没有改动',
    undoneMark: '已撤销',
    nothingToUndo: '没有能撤销的改动',
    noChange: (id: string) => `没有这次改动，或者不是这个对话做的：${id}`,
    alreadyUndone: '这次改动已经撤销过了',
    cannotUndo: '这次改动没有留下能撤销的内容',
    undone: (what: string) => `已撤销：${what}`,
    undoBlocked: (reason: string) => `撤销不了：${reason}`,
    undoConflict: (files: string) => `这些地方之后又被改过，撤销会冲突，没有动：${files}`,
    undoDeclined: '用户没有同意撤销，什么都没动',
    undoAsk: (items: string) => `这些内容在 Codex 改完之后又被改过，仍要撤销吗？\n${items}`,
    fieldLater: '我后来的修改',
    laterEdits: { keep: '保留，不撤销', overwrite: '盖掉，照样撤销' },
    undoAgree: '仍然撤销',
    granted: (name: string, id: string, scope: string, library: boolean) =>
      `用户允许这个对话使用「${name}」（${id}），权限 ${scope}${library ? '，包括整个素材库和风格库' : ''}`,
    declined:
      '没有得到允许。不要重复请求，说明需要授权后等用户决定，不操作界面代点。用户没看到确认框时，请用户把这个对话换成会询问的权限再试，授权后可以换回来',
    cannotAsk: '这个版本的 Codex 弹不出确认框，不能授权。请用户更新 Codex 后再试',
    askLink:
      '要交出能登录 DFS 工作台的链接吗？打开它就能看和改全部项目，这个页面和能操作它的 Codex 都拿得到。10 分钟内有效，只能用一次',
    fieldLink: '链接',
    links: { keep: '不交出', share: '交出链接' },
    released: (name: string) => `已收回对「${name}」的授权`,
    none: '还没有项目。请用户先在 DFS Console 里新建一个',
    accessNone: '未授权',
    currentMark: '这个对话当前的项目',
    otherProject: (name: string, current: string | null) =>
      `${current ? `用户现在让这个对话用「${current}」` : '用户没有给这个对话选项目'}，没有改「${name}」。用户就是要改「${name}」时，用 use_project 请他确认换过去`,
    askLeave: (name: string) => `同意后，这个对话改用新的项目，不再改「${name}」。`,
    accessLine: (scope: string, library: boolean) => `已授权 ${scope}${library ? '，含整个素材库' : ''}`,
    askOne: (name: string, scope: string) =>
      `允许这个 Codex 对话使用 DFS 项目「${name}」吗？这次需要：${scope}。只对这个对话有效，随时可以收回`,
    askAny: (scope: string) => `让这个 Codex 对话使用哪个 DFS 项目？这次需要：${scope}。只对这个对话有效，随时可以收回`,
    fieldProject: '项目',
    fieldAccess: '权限',
    fieldLibrary: '也能查整个素材库和风格库',
    scopes: { read: '只看（含项目约定和它用的风格）', edit: '能改分镜和时间线', render: '能改，也能出片' },
  },
  en: {
    project:
      'DFS project ID starting with prj_, from list_projects or use_project. Required on every call; the previous one is never assumed',
    requestId:
      'Optional. An ID you choose for this change. Send the same one again when retrying after no reply, and it runs only once',
    findAssets:
      "Find assets by name, kind, source, duration, transcript, favorite or collection, newest first. Searches this project's assets by default; scope library searches the whole library, which the user must allow together with the project. One per line: ID | name | relative path (if any) | kind | duration | width×height. Use get_asset for details and look_at_asset for the picture",
    assetScope: 'project searches this project only (default); library searches the whole library',
    getTopic: "Read this project's chosen outline, sponsor requirements (brief) and adopted materials. Read-only",
    getGuide:
      "Read DFS's methods and standards, the same text the console's own assistant uses. Read the topic for the task before starting; no need to read one again in the same conversation. Without topic it gives the general rules and the list of topics. Needs no access. With project it adds that project's own conventions and the rules for its engine, which needs access to the project first",
    guideTopic:
      'Leave out for the general rules and the list. Plugin names: storyboard (panels and style rules), shotlist (shots and motions), editor (editing, rendering, checks, publishing preparation), assets (finding assets), styles, topics. Skill names from the list work too',
    guideProject: 'Optional. ID of a DFS project this conversation may use',
    listProjects:
      'List the DFS projects on this computer: name, ID, whether this conversation may use each one, and which one it currently works on. Names and IDs only; what is inside needs the user to allow it through use_project',
    useProject:
      'Ask the user to let this Codex conversation use a DFS project. A confirmation appears where the user picks the project and the access. A conversation only changes its current project, so agreeing to edit or render moves it to that project. Leave out project to let the user choose. Returns at once if already allowed. If the user declines, do not ask again on your own',
    askedProject: 'The project ID wanted. Leave out to let the user pick in the confirmation',
    access:
      'The highest access needed: read only looks, edit can change the storyboard and timeline, render can also render. Ask for what this task needs and no more',
    library: 'true when the user wants assets from other projects or the whole library, or the style library',
    releaseProject:
      "Give up this conversation's access to a project. Use when the user is done, says so, or switches projects",
    listChanges:
      'List the changes this conversation made in the project, newest first: change ID, tool, subject, time, and whether undone',
    undoChange:
      'Undo one change made by this conversation, the latest when change is left out. Only reverts what that change touched and never overwrites later manual edits: where they overlap, the user confirms or it stops and explains',
    change: 'Change ID starting with chg_, from the result of a change or list_changes',
    titles: {
      getGuide: 'Read DFS guidance',
      listProjects: 'List DFS projects',
      useProject: 'Ask to use a DFS project',
      releaseProject: 'Give up project access',
      listChanges: 'List changes',
      undoChange: 'Undo a change',
    },
    instructions:
      'DFS Console holds the video projects, assets, storyboards, timelines and renders. For video work read the "dfs-video" skill first, and get_guide for methods as needed. Every tool needs project; without access, ask the user through use_project. Read before editing and write against the version you read. Addresses starting with /p/ or /g/ in results do not open in Codex, so never show them to the user; use open_workbench for the interface.',
    noThread:
      "Can't tell which Codex conversation this is, so no project can be allowed. Update Codex and try again. open_workbench still opens the interface",
    badVersion: 'DFS Console was updated. Reopen this Codex conversation and try again',
    noProject: (id: string) => `No such project: ${id}. See list_projects`,
    noAccess: (name: string) => `The user has not let this conversation use "${name}". Ask through use_project first`,
    needScope: (name: string, scope: string) =>
      `This conversation needs ${scope} access to "${name}". Ask the user through use_project`,
    needLibrary:
      "Access covers this project's own assets and the styles it uses. For the whole asset or style library, call use_project with library: true to ask the user",
    otherAsset: (id: string) =>
      `Asset ${id} isn't in this project or doesn't exist. To use the whole library, call use_project with library: true to ask the user`,
    remoteAsset: 'Only assets on this computer can be used',
    unknownTool: (name: string) => `No such tool: ${name}`,
    badArguments: 'Bad arguments',
    notRunning: (plugin: string) => `"${plugin}" is not running. See the reason in DFS`,
    toolFailed: (reason: string) => `The tool did not finish: ${reason}`,
    changed: (id: string) => `Change ID: ${id}. Undo it with undo_change`,
    changedFiles: (id: string, files: string) => `Change ID: ${id}. Undo it with undo_change. Changed ${files}`,
    noUndo: "undo_change can't revert this one. To go back, the user does it in DFS",
    noSnapshot: (reason: string) => `The state before the change was not recorded, so it can't be undone: ${reason}`,
    changedMeanwhile: 'other edits landed in the project at the same moment, so this one cannot be told apart',
    noChanges: 'This conversation has made no changes in this project',
    undoneMark: 'undone',
    nothingToUndo: 'Nothing to undo',
    noChange: (id: string) => `No such change, or another conversation made it: ${id}`,
    alreadyUndone: 'This change was already undone',
    cannotUndo: 'This change left nothing to undo',
    undone: (what: string) => `Undone: ${what}`,
    undoBlocked: (reason: string) => `Can't undo: ${reason}`,
    undoConflict: (files: string) =>
      `These were edited again afterwards and undoing would clash, so nothing was touched: ${files}`,
    undoDeclined: 'The user did not agree to undo. Nothing was touched',
    undoAsk: (items: string) => `These were edited again after Codex changed them. Undo anyway?\n${items}`,
    fieldLater: 'My later edits',
    laterEdits: { keep: 'Keep them, do not undo', overwrite: 'Overwrite them and undo' },
    undoAgree: 'Undo anyway',
    granted: (name: string, id: string, scope: string, library: boolean) =>
      `The user lets this conversation use "${name}" (${id}) with ${scope} access${library ? ', including the whole asset and style libraries' : ''}`,
    declined:
      'Access was not allowed. Do not ask again or operate the interface to allow it yourself; explain that it is needed and wait for the user. If the user saw no confirmation, ask them to switch this conversation to a permission mode that asks and try again. They can switch back afterwards',
    cannotAsk:
      "This version of Codex can't show a confirmation, so access can't be allowed. Ask the user to update Codex and try again",
    askLink:
      'Hand out a link that signs in to the DFS console? Opening it lets anyone view and change every project, and this page and a Codex that can operate it can both read it. It works once, within 10 minutes',
    fieldLink: 'Link',
    links: { keep: "Don't hand it out", share: 'Hand out the link' },
    released: (name: string) => `Access to "${name}" was given up`,
    none: 'No projects yet. Ask the user to create one in DFS Console first',
    accessNone: 'no access',
    currentMark: 'the project this conversation currently works on',
    otherProject: (name: string, current: string | null) =>
      `${current ? `The user now has this conversation working on "${current}"` : 'The user has not chosen a project for this conversation'}, so "${name}" was not changed. If the user does mean "${name}", ask them to confirm the switch through use_project`,
    askLeave: (name: string) =>
      `If you agree, this conversation moves to the new project and no longer changes "${name}".`,
    accessLine: (scope: string, library: boolean) => `${scope} access${library ? ', with the whole library' : ''}`,
    askOne: (name: string, scope: string) =>
      `Let this Codex conversation use the DFS project "${name}"? It needs: ${scope}. Applies to this conversation only, and you can take it back any time`,
    askAny: (scope: string) =>
      `Which DFS project may this Codex conversation use? It needs: ${scope}. Applies to this conversation only, and you can take it back any time`,
    fieldProject: 'Project',
    fieldAccess: 'Access',
    fieldLibrary: 'Also search the whole asset and style libraries',
    scopes: {
      read: 'Look only (with its conventions and the styles it uses)',
      edit: 'Change the storyboard and timeline',
      render: 'Change and render',
    },
  },
})
