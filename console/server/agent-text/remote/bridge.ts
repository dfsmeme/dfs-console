import { bilingual } from '@dfs/contracts'

export const remoteBridgeText = bilingual({
  zh: {
    ask: '需要负责人决定时，向原操作端提一个文字问题，登记后就结束本轮。不要和其他操作并行调用，不要猜答案，下一轮收到回答后再继续。',
    reply: (question: string, answer: string) =>
      `负责人回答了你在上轮通过 ask_operator 登记的问题。根据回答继续，遵守原授权范围。回答只含文字，不附带素材，也不批准任何操作。\n${JSON.stringify({ question, answer })}`,
    waiting: '问题已登记，正在等负责人回答。现在结束本轮，不要继续调用工具。',
    serverTitle: '远程项目',
    projectInfo: '读这个会话指向的远程项目：所在机器、项目名、引擎、授权能做的事、到期时间和现在连不连得上',
    listFiles: '列远程项目里的一层目录：名字、种类、大小、修改时间',
    readFile:
      '按行读远程项目里的一个文件（一次最多 2000 行、256 KB），带整文件的 sha256、总行数和下一段从哪行开始；二进制文件只回大小和哈希',
    searchFiles: '在远程项目里按路径名或内容搜索（不分大小写的子串），最多 200 条',
    path: '项目里的相对路径，用 / 分隔；不能用绝对路径、盘符、~ 或 ..',
    dirPath: '项目里的相对目录，空着是项目根目录',
    offset: '从第几行开始（从 1 起）',
    limit: '最多读几行',
    query: '要找的文字',
    mode: 'name 按路径名，content 按文件内容',
    within: '只在这个相对目录里搜',
    pluginTool: (machine: string, description: string) => `（在 ${machine} 上的项目里）${description}`,
    offline: (machine: string) => `连不上 ${machine}，先别动手，等它连上再试；需要时告诉负责人`,
    turnOver:
      '这一轮已经结束，不再接受改动、检查和出片：这一轮之后还在跑的子代理不能动那台电脑上的项目，要改就在下一轮里做',
    cancelUnconfirmed: (machine: string) =>
      `停止未确认：连不上 ${machine}，不知道出片停没停。告诉负责人可以去 ${machine} 本机停，连上后再用 render_status 看`,
    attachmentOnly: '只能按 ID 读取这个会话交出的素材或目标电脑授权的素材，不能搜索本机素材库或获取原件路径',
    assetTool: (here: string, description: string) =>
      `（素材库：这台 ${here} 的素材 ID 不带机器，别的机器的写成 remote~<机器>~<ID>，读和分析都在素材所在的那台做）${description}`,
    cutTool: (machine: string) =>
      `（剪在 ${machine} 上做，新录音存进 ${machine} 的素材库、算这个项目的，返回的 ID 写成 remote~<机器>~<ID>。用交给这个会话的本机录音时先传过去，还在传就过一会儿用同样的参数再调）`,
    cutNotGranted: (machine: string) => `${machine} 上的这个项目没有授权改，不能剪出新录音，这次没有剪`,
    cutUnsupported: (machine: string) => `${machine} 的工作台版本还不能剪录音，这次没有剪。告诉负责人先升级 ${machine}`,
    noLocalAsset: (id: string) => `这台的素材库里没有素材 ${id}，这次没有写`,
    shipPending: (name: string, machine: string, percent: string) =>
      `正在把素材「${name}」传到 ${machine}（${percent}），传完前这次写入还没做。过一会儿用完全一样的参数再调一次；负责人在会话里看得到进度、可以停`,
    shipFailed: (name: string, reason: string) => `素材「${name}」没传过去，这次没有写${reason ? `：${reason}` : ''}`,
    shipStopped: (name: string) => `负责人停了素材「${name}」的传输，这次没有写；除非负责人再要求，不要再调`,
    shipOffline: (name: string, machine: string) =>
      `连不上 ${machine}，素材「${name}」没传完，这次没有写；连上后用同样的参数再调一次，已传的部分不会重传`,
    elsewhereAsset: (refs: string) =>
      `这些素材不在这台，也不在项目那台：${refs}。现在只能用这台和项目所在那台的素材，这次没有写`,
    originHere: (here: string, machine: string) =>
      `原件在 ${here}（这台），这里拿不到原件；需要时用上它（写进分镜、镜头或剪辑）会传到项目那台 ${machine}。要看内容用 assets_look_at_asset 或 assets_transcribe_asset，在 ${here} 上做`,
    originProject: (machine: string) =>
      `原件在 ${machine}，就是项目所在的那台；用上它时那台直接用自己的那份，不用传。要看内容用 assets_look_at_asset 或 assets_transcribe_asset，在 ${machine} 上做`,
    writeFile:
      '在远程项目里整文件写入（新建或覆盖）。要带读到时的 sha256；新建文件写 absent。那台电脑上的文件在你读之后被改过，就会拒绝并给出现在的 sha256：重读，再按新内容改',
    editFile:
      '按原文替换改远程项目里的一个文本文件，可以一次给几处。每处的原文要和文件里一字不差、只出现一次；要带读到时的 sha256，文件被改过就拒绝，重读后再改',
    content: '文件的全部新内容（UTF-8 文字）',
    expected: '读这个文件时拿到的 sha256；新建文件写 absent',
    edits: '要替换的几处，按顺序替换',
    oldText: '文件里现有的原文，一字不差，只出现一次',
    newText: '换成的文字',
    instructions: (machine: string, project: string, edit: boolean, delegated = false) =>
      [
        `这次只处理「${machine}」上的项目「${project}」。文件和插件都由项目所在机管理。`,
        '这是独立会话，不能派子对话或开工作树。只用 remote 工具，按授权用 list_files、read_file、search_files 查文件，storyboard_ 和 shotlist_ 工具处理分镜表和镜头表。',
        ...(delegated ? ['需要负责人回答时，若有 ask_operator 工具就单独调用它并结束本轮。'] : []),
        delegated
          ? '只能使用本轮明确交给你的项目素材 ID，不能搜索助手端或其他电脑的素材库。'
          : `assets_ 开头的工具按 ID 看、转写素材，授权了改时还能用 assets_cut_voiceover 剪口播：交给这个会话的本机素材和 ${machine} 上的素材（ID 写成 remote~<机器>~<ID>）都在原机读，不搬原件。写进分镜、镜头或剪辑时，用到的这台的素材会先传到 ${machine}，工具会说还在传，过一会儿用同样的参数再调。`,
        '你的工作目录是一个空目录，不是项目；这台电脑上的命令、补丁、看图工具在这个会话里都用不了，也不要试图在这台电脑上找同名的项目。',
        edit
          ? '路径一律写项目里的相对路径。改文件用 remote 的 edit_file 或 write_file，带上读到时的 sha256；被拒说文件改过了，就重读再改，不要硬写。改分镜、镜头时带上读到的版本号。操作结果不明时先查实际结果，不能再次提交同一改动或出片。'
          : '路径一律写项目里的相对路径。这个项目只授权了读，不能改那台电脑上的文件和分镜、镜头。',
      ].join('\n'),
    regranted: (instructions: string) =>
      `这个项目的授权改了，从这一轮起按下面的说明做，前面说明里和它不一样的地方不再适用：\n${instructions}`,
  },
  en: {
    ask: 'Ask the original operator one text question when a decision is required. Call this alone, then end the turn. Do not infer an answer. Resume only when the operator replies in a later turn.',
    reply: (question: string, answer: string) =>
      `The operator replied to your previous ask_operator question. Continue based on the answer within the existing grant. The answer is text only. It attaches no assets and approves no operations.\n${JSON.stringify({ question, answer })}`,
    waiting: 'Question saved. Waiting for the operator to answer. End this turn now without calling more tools.',
    serverTitle: 'Remote project',
    projectInfo:
      'Read the remote project this session points to: its machine, project name, engine, granted kinds of work, expiry and whether it is reachable now',
    listFiles: 'List one folder level in the remote project: name, kind, size, modified time',
    readFile:
      'Read a file in the remote project by lines (up to 2000 lines or 256 KB at a time), with the whole-file sha256, the total line count and where the next part starts; binary files return only size and hash',
    searchFiles: 'Search the remote project by path name or content (case-insensitive substring), up to 200 hits',
    path: 'Path relative to the project, separated by /; no absolute paths, drive letters, ~ or ..',
    dirPath: 'Folder relative to the project; empty means the project root',
    offset: 'First line to read (starting at 1)',
    limit: 'How many lines to read at most',
    query: 'Text to look for',
    mode: 'name searches path names, content searches file contents',
    within: 'Only search inside this relative folder',
    pluginTool: (machine: string, description: string) => `(In the project on ${machine}) ${description}`,
    offline: (machine: string) =>
      `Can't reach ${machine}. Hold off and try again once it is back; tell the owner if needed`,
    turnOver:
      'This turn has ended, so changes, checks and renders are no longer accepted: a subagent still running after the turn cannot touch the project on that computer; make the change in the next turn',
    cancelUnconfirmed: (machine: string) =>
      `Stop not confirmed: can't reach ${machine}, so it's unknown whether the render stopped. Tell the owner they can stop it on ${machine} itself; check render_status once it is back`,
    attachmentOnly:
      'Use the ID of an asset attached to this session or shared by the target computer. Local library search and original file paths are unavailable.',
    assetTool: (here: string, description: string) =>
      `(Asset library: assets on this computer, ${here}, have plain IDs; other machines' are written remote~<machine>~<ID>; reading and analysis run on the machine that holds the asset) ${description}`,
    cutTool: (machine: string) =>
      `(The cut runs on ${machine}; the new recording goes into the library there and belongs to this project, and its ID comes back as remote~<machine>~<ID>. A recording attached to this session from this computer is sent there first; if it's still sending, call again later with the same arguments) `,
    cutNotGranted: (machine: string) =>
      `Editing isn't granted for this project on ${machine}, so no new recording can be made; nothing was cut`,
    cutUnsupported: (machine: string) =>
      `The console on ${machine} is too old to cut recordings; nothing was cut. Ask the owner to update ${machine} first`,
    noLocalAsset: (id: string) => `There's no asset ${id} in this computer's library; nothing was written`,
    shipPending: (name: string, machine: string, percent: string) =>
      `Sending asset "${name}" to ${machine} (${percent}); the write hasn't happened yet. Call again in a little while with exactly the same arguments; the owner sees the progress in the session and can stop it`,
    shipFailed: (name: string, reason: string) =>
      `Asset "${name}" didn't get there, so nothing was written${reason ? `: ${reason}` : ''}`,
    shipStopped: (name: string) =>
      `The owner stopped sending asset "${name}", so nothing was written; don't call again unless the owner asks`,
    shipOffline: (name: string, machine: string) =>
      `Can't reach ${machine}, so asset "${name}" wasn't fully sent and nothing was written; call again with the same arguments once it is back, what already arrived isn't sent again`,
    elsewhereAsset: (refs: string) =>
      `These assets are neither on this computer nor on the project's: ${refs}. Only assets from this computer and the project's computer can be used for now; nothing was written`,
    originHere: (here: string, machine: string) =>
      `The original is on ${here} (this computer) and can't be fetched here; using it (in the storyboard, shots or edit) sends it to the project's computer, ${machine}. To see what's in it, use assets_look_at_asset or assets_transcribe_asset; they run on ${here}`,
    originProject: (machine: string) =>
      `The original is on ${machine}, the project's own computer; using it there uses that copy, nothing is sent. To see what's in it, use assets_look_at_asset or assets_transcribe_asset; they run on ${machine}`,
    writeFile:
      'Write a whole file in the remote project (create or overwrite). Give the sha256 you read; for a new file give absent. If the file on that computer changed after you read it, the write is refused with the current sha256: read it again, then edit the new content',
    editFile:
      'Edit a text file in the remote project by replacing original text, several places at once if needed. Each original must match the file exactly and appear once. Give the sha256 you read; if the file changed, the edit is refused: read it again, then edit',
    content: 'The full new content of the file (UTF-8 text)',
    expected: 'The sha256 you got when reading the file; for a new file give absent',
    edits: 'The places to replace, applied in order',
    oldText: 'Text currently in the file, matching exactly and appearing once',
    newText: 'The replacement text',
    instructions: (machine: string, project: string, edit: boolean, delegated = false) =>
      [
        `Work only on "${project}" on "${machine}", which manages its files and plugins.`,
        'Independent session. No child chats or worktrees. Use only granted remote tools, list_files, read_file and search_files for files and storyboard_ and shotlist_ tools for panels and shots.',
        ...(delegated
          ? ['When you need a decision and ask_operator is available, call it alone and end the turn.']
          : []),
        delegated
          ? 'Use only project asset IDs explicitly provided in this turn. Do not search the agent computer or other libraries.'
          : `Use assets_ tools to view and transcribe assets by ID, and assets_cut_voiceover to cut a voiceover when editing is granted. Local assets attached to this session and those on ${machine} (IDs written remote~<machine>~<ID>) are read where they are, the originals don't move. When a write to the storyboard, shots or edit uses an asset from this computer, it is sent to ${machine} first; the tool says it's still sending, so call again later with the same arguments.`,
        "Your working folder is an empty folder, not the project. This computer's command, patch and image tools don't work in this session, and don't look for a project with the same name on this computer.",
        edit
          ? 'Always use paths relative to the project. Change files with edit_file or write_file from remote and give the sha256 you read; if a change is refused because the file changed, read it again and redo the edit instead of forcing it. Give the version you read when changing the storyboard or shots. If an outcome is unknown, check the actual result before proceeding. Do not resubmit the edit or render.'
          : "Always use paths relative to the project. Only reading is granted for this project; you can't change files, the storyboard or shots on that computer.",
      ].join('\n'),
    regranted: (instructions: string) =>
      `The grant for this project changed. From this turn on, follow the notes below; where earlier notes differ, they no longer apply:\n${instructions}`,
  },
})
