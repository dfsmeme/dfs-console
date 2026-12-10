import { bilingual } from '@dfs/contracts'

export const orchestratorToolsText = bilingual({
  zh: {
    serverTitle: '工作台',
    shared: {
      threadId: '对话 ID（thr_ 开头）',
      taskId: '子任务 ID（task_ 开头），delegate_task 给的',
      title: '对话标题；不填按第一条消息起',
      provider: '助手',
      model: '模型 ID，orchestrator_capabilities 里列的',
      effort: '推理强度；null 是模型默认的',
      permissionMode: '权限模式',
      projectId: '工程 ID；不填是当前工程',
    },
    capabilities: {
      title: '查编排能用的助手',
      description:
        '查你自己（对话 ID、助手、模型、推理强度、权限模式、第几层）和能派的助手：能不能用、模型、推理强度，以及你能用的权限模式。要换助手或模型时先看这个。',
    },
    delegate: {
      title: '派子任务',
      description: (depth: number) =>
        `派一个子对话做 task：它只拿到这段文字，不带本对话的历史，所以 task 要写全。isolation：shared（默认）和你在同一个目录里干活；worktree 在这个工程的一个 git 工作树里、自己的分支（dfs/<子对话>）上干活，不碰你的目录，适合几个子对话同时改同一批文件（工程要是 git 仓库，从你目录当前的提交开出，没提交的改动不带过去）。provider、model、effort、permissionMode 不填就用你的；权限模式不能高于你的。做完时它最后的回复自动写回这里并唤醒你：不用等、不用轮询，手上没别的事就结束这一轮；worktree 的结果里带分支和改了的文件，由你用 git 合回（工作台不合并）。子对话最多 ${depth} 层。返回 taskId 和子对话的 threadId。`,
      task: '要它做的事，写全',
      isolation: 'shared（默认）：和你同一个目录；worktree：单独的 git 工作树和分支',
    },
    status: {
      title: '查子任务',
      description:
        '查你派的一个子任务：status（running、completed、failed、interrupted、cancelled）、result（子对话最后的回复）、worktree（在工作树里时：分支、新的提交、改了的文件、没提交的改动）、它在等的问题和批准。结果会自动写回你的对话，平时不用查。',
    },
    cancel: {
      title: '取消子任务',
      description: '停下你派的一个还在运行的子任务，连同它的子对话；结果不再写回。',
    },
    list: {
      title: '列出对话',
      description:
        '列出对话，最近更新的在前：默认是当前工程的，allProjects 为 true 是所有工程的。state 是 idle（空闲）、running（在跑）、waiting（在等批准或回答）；parentId 是它的父对话。翻页把 nextCursor 填进 cursor。',
      allProjects: '列所有工程的对话',
      cursor: '上次的 nextCursor',
      limit: (count: number) => `默认 ${count}`,
    },
    read: {
      title: '读对话',
      description:
        '读一个对话，从最新往前读。view 为 messages（默认）只给消息和助手的回复，role 是 owner（负责人）、thread（别的对话发来的）或 agent；items 给全部条目（命令、改文件、工具调用、插件卡片等）。负责人消息前的 [撤销] 是撤销那一轮时写的说明，[视图告知] 是视图交给助手的上下文。往前翻把 earlier 填进 before。每条文字超过 maxChars 截断。',
      before: '上次的 earlier',
      limit: (count: number) => `默认 ${count}`,
      maxChars: (count: number) => `默认 ${count}`,
    },
    send: {
      title: '给对话发消息',
      description:
        '给另一个对话发一条消息，对方看到的消息会写明是你这个对话发的。mode：auto（默认，对方空闲就开一轮，在跑就插进这一轮，插不进就排队）、steer（只插进这一轮）、queue（这一轮做完再发）、restart（停下这一轮再发）。对方的权限模式不能高于你的。',
      message: '消息',
    },
    wait: {
      title: '等对话',
      description: (defaultMs: number, maxMs: number) =>
        `等一个对话这一轮结束或停下来等批准、回答，最多等 timeoutMs（默认 ${defaultMs}，最多 ${maxMs}）。返回 state 和最后一轮的回复；timedOut 为 true 是还在跑。你派的子任务不用等，做完会自动唤醒你。`,
    },
    interrupt: {
      title: '打断对话',
      description: '停下另一个对话正在跑的这一轮，连同它的子对话。',
    },
    launch: {
      title: '新开对话',
      description:
        '在一个工程里新开一个普通对话（不是子对话）并发出第一条消息，对方看到的是从你这个对话来的。projectId 不填是当前工程；provider、model、effort、permissionMode 不填就用你的，权限模式不能高于你的。它的结果不会写回这里。',
      message: '第一条消息',
    },
    rename: {
      title: '改对话名',
      description: '改一个对话的标题，threadId 不填是你自己这个对话。',
      newTitle: '新标题',
    },
    answer: {
      title: '回答子对话的问题',
      description:
        '回答你派出的子对话（含更下层的）在等的问题卡片。answers 按问题顺序，每个给 picked（选中的选项名）或 other（自己写的回答）。approvalId 不填是它在等的第一张问题卡片。批准（执行命令、改文件等）只能由负责人点，你不能替负责人批准。',
    },
    climbOnly: (name: string) => `爬坡里改、评的对话不能用 ${name}`,
    badMode: (mode: string) => `没有 mode ${mode}；能用：auto、steer、queue、restart`,
    noTool: (name: string) => `没有工具 ${name}`,
  },
  en: {
    serverTitle: 'Console',
    shared: {
      threadId: 'Chat ID (starts with thr_)',
      taskId: 'Subtask ID (starts with task_), from delegate_task',
      title: 'Chat title; left out, it comes from the first message',
      provider: 'Agent',
      model: 'Model ID, as listed by orchestrator_capabilities',
      effort: 'Reasoning effort; null is the model default',
      permissionMode: 'Permission mode',
      projectId: 'Project ID; left out, the current project',
    },
    capabilities: {
      title: 'Check available agents',
      description:
        'Shows you (chat ID, agent, model, reasoning effort, permission mode, level) and the agents you can send: whether each is available, its models and reasoning efforts, and the permission modes you can use. Check this before switching agent or model.',
    },
    delegate: {
      title: 'Send a subtask',
      description: (depth: number) =>
        `Sends a child chat to do task. It gets only this text, not this chat's history, so write the task in full. isolation: shared (default) works in the same folder as you; worktree works in a git worktree of this project on its own branch (dfs/<child chat>) without touching your folder, which suits several child chats changing the same files at once (the project must be a git repository; it opens from your folder's current commit, and uncommitted changes are not carried over). provider, model, effort and permissionMode default to yours; the permission mode cannot be higher than yours. When it finishes, its last reply is written back here and you are woken up: no need to wait or poll; if you have nothing else to do, end this turn. A worktree result includes the branch and changed files, and you merge them back with git (the console does not merge). Child chats go at most ${depth} levels deep. Returns taskId and the child chat's threadId.`,
      task: 'What it should do, written in full',
      isolation: 'shared (default): the same folder as you; worktree: its own git worktree and branch',
    },
    status: {
      title: 'Check a subtask',
      description:
        'Checks a subtask you sent: status (running, completed, failed, interrupted, cancelled), result (the child chat’s last reply), worktree (when in a worktree: branch, new commits, changed files, uncommitted changes), and the questions and approvals it is waiting on. Results are written back to your chat automatically, so usually you do not need this.',
    },
    cancel: {
      title: 'Cancel a subtask',
      description:
        'Stops a running subtask you sent, along with its child chats; its result is no longer written back.',
    },
    list: {
      title: 'List chats',
      description:
        'Lists chats, most recently updated first: by default those of the current project; with allProjects true, those of all projects. state is idle, running, or waiting (for an approval or answer); parentId is its parent chat. To page, put nextCursor into cursor.',
      allProjects: 'List chats of all projects',
      cursor: 'The previous nextCursor',
      limit: (count: number) => `Default ${count}`,
    },
    read: {
      title: 'Read a chat',
      description:
        'Reads a chat from the newest backwards. view messages (default) gives only messages and agent replies, with role owner (the user), thread (sent by another chat) or agent; items gives every item (commands, file edits, tool calls, plugin cards and so on). [Undo] before a user message is the note written when that turn was undone; [From the view] is context a view gave the agent. To go further back, put earlier into before. Each text longer than maxChars is cut.',
      before: 'The previous earlier',
      limit: (count: number) => `Default ${count}`,
      maxChars: (count: number) => `Default ${count}`,
    },
    send: {
      title: 'Message a chat',
      description:
        'Sends a message to another chat; the other side sees that it came from this chat. mode: auto (default: starts a turn if the other chat is idle, joins the running turn if it is busy, queues if it cannot join), steer (only joins the running turn), queue (sends after this turn ends), restart (stops this turn, then sends). The other chat’s permission mode cannot be higher than yours.',
      message: 'Message',
    },
    wait: {
      title: 'Wait for a chat',
      description: (defaultMs: number, maxMs: number) =>
        `Waits until a chat ends its turn or stops to wait for an approval or answer, at most timeoutMs (default ${defaultMs}, at most ${maxMs}). Returns state and the last turn’s reply; timedOut true means it is still running. No need to wait for subtasks you sent: they wake you when done.`,
    },
    interrupt: {
      title: 'Interrupt a chat',
      description: 'Stops the running turn of another chat, along with its child chats.',
    },
    launch: {
      title: 'Start a chat',
      description:
        'Starts a regular chat (not a child chat) in a project and sends the first message; the other side sees it came from this chat. projectId left out is the current project; provider, model, effort and permissionMode default to yours, and the permission mode cannot be higher than yours. Its results are not written back here.',
      message: 'First message',
    },
    rename: {
      title: 'Rename a chat',
      description: 'Changes a chat’s title; threadId left out is this chat.',
      newTitle: 'New title',
    },
    answer: {
      title: 'Answer a child chat',
      description:
        'Answers a question card that a child chat you sent (or one further down) is waiting on. answers follow the question order; each gives picked (the chosen option labels) or other (your own answer). approvalId left out is the first question card it is waiting on. Approvals (running commands, editing files and so on) can only be given by the user; you cannot approve for them.',
    },
    climbOnly: (name: string) => `Improver and reviewer chats in a hill climb cannot use ${name}`,
    badMode: (mode: string) => `No mode ${mode}; available: auto, steer, queue, restart`,
    noTool: (name: string) => `No tool ${name}`,
  },
})
