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
        '查自己、层数和工作树。派前核对 you.canDelegate、已启用助手的 available、模型和推理强度、permissionModes 的 allowed。',
    },
    delegate: {
      title: '派子任务',
      description: (depth: number) =>
        `派本机子对话，最多 ${depth} 层。只并行派互不覆盖的组。默认沿用助手、模型、推理强度和权限，未经指定不换助手或模型，不能提权。返回 taskId、threadId，最后回复自动写回。逐组核实已完成、待定和失败项，由你统一合写、出片。`,
      task: '子对话看不到父对话历史。写明目标、可访问的对象 ID 或路径与版本、读写范围、约束和要交回的结果与依据。口头“只读”不能替代权限控制。',
      isolation:
        'shared 默认共用目录。worktree 从当前 git 提交开分支，不含未提交改动，需自行合回。两者都共享插件数据。',
    },
    status: {
      title: '查子任务',
      resultSeq: '写回消息里的结果序号。指定时只读该轮，不影响新一轮。',
      description:
        '按 taskId 查自己派的子任务（status、result、worktree、pending）。待定或失败先核对状态和实际进度，有依据的问题用 thread_answer，需续办用 thread_send 给原 threadId 只补缺项，不重复派单。',
    },
    cancel: {
      title: '取消子任务',
      description: '停下你派的一个还在运行的子任务，连同它的子对话；结果不再写回。',
    },
    list: {
      title: '列出对话',
      description:
        '按最近更新列当前工程对话，allProjects 查全部。state 为 idle、running 或 waiting（等批准或回答），parentId 指父对话。用 nextCursor 翻页。',
      allProjects: '列所有工程的对话',
      cursor: '上次的 nextCursor',
      limit: (count: number) => `默认 ${count}`,
    },
    read: {
      title: '读对话',
      description:
        '从新往前读，earlier 传给 before 翻页，每条最多 maxChars。view 默认 messages（owner 负责人、thread 其他对话、agent 助手），items 含全部条目。[撤销] 是撤销说明，[视图告知] 仅供参考。',
      before: '上次的 earlier',
      limit: (count: number) => `默认 ${count}`,
      maxChars: (count: number) => `默认 ${count}`,
    },
    send: {
      title: '给对话发消息',
      description:
        '给权限不高于你的其他对话发带来源的消息。空闲开新一轮。运行时 auto 默认插话，插不进排队，steer 只插话，queue 排队，restart 打断重来。',
      message: '消息',
    },
    wait: {
      title: '等对话',
      description: (defaultMs: number, maxMs: number) =>
        `等对话结束本轮或等批准、回答，返回 state 和最后一轮回复。timeoutMs 默认 ${defaultMs}，最多 ${maxMs}，timedOut 表示仍在跑。勿用来等子任务。`,
    },
    interrupt: {
      title: '打断对话',
      description: '停下另一个对话正在跑的这一轮，连同它的子对话。',
    },
    launch: {
      title: '新开对话',
      description:
        '在指定工程开普通对话并发带来源的第一条消息。默认沿用你的助手、模型、推理强度和权限，不能提权。没有父子关系或自动回写。',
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
        '只答自己派出的子孙对话的问题卡。按顺序给 answers，每题填 picked（选项名）或 other（自填）。approvalId 默认第一张问题卡。批准只能由负责人点。',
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
        'Check your level, worktree, you.canDelegate, enabled providers (available, models and efforts) and permissionModes (allowed).',
    },
    delegate: {
      title: 'Send a subtask',
      description: (depth: number) =>
        `Delegate to a local child chat (max depth ${depth}). Parallelize only independent groups. Keep your agent, model, effort and permissions by default. Switch agents or models only as requested. Cannot exceed your permissions. Returns taskId and threadId. Final replies return automatically. Verify completed, pending and failed work per group. Handle integration and rendering centrally.`,
      task: 'No parent history. Give goal, accessible IDs or paths and versions, read/write scope, constraints, deliverables and evidence. Saying “read-only” does not enforce permissions.',
      isolation:
        'shared (default) shares your folder. worktree branches from the current git commit, excludes uncommitted changes and needs manual merging. Both share plugin data.',
    },
    status: {
      title: 'Check a subtask',
      resultSeq: 'Result sequence from a delivery. Read only that turn without affecting later ones.',
      description:
        'Check your subtask by taskId (status, result, worktree, pending). For pending or failed work verify status and actual progress first. Use thread_answer for questions you can resolve, thread_send on the original threadId for remaining work. Never duplicate assignments.',
    },
    cancel: {
      title: 'Cancel a subtask',
      description:
        'Stops a running subtask you sent, along with its child chats; its result is no longer written back.',
    },
    list: {
      title: 'List chats',
      description:
        'List project chats by latest update, or all with allProjects. state is idle, running or waiting (approval or answer). parentId identifies the parent. Page with nextCursor.',
      allProjects: 'List chats of all projects',
      cursor: 'The previous nextCursor',
      limit: (count: number) => `Default ${count}`,
    },
    read: {
      title: 'Read a chat',
      description:
        'Read newest first, passing earlier as before to page. maxChars limits each entry. Default view messages gives owner (user), thread (another chat) and agent replies. items includes all entries. [Undo] marks undo notes, [From the view] is reference only.',
      before: 'The previous earlier',
      limit: (count: number) => `Default ${count}`,
      maxChars: (count: number) => `Default ${count}`,
    },
    send: {
      title: 'Message a chat',
      description:
        'Message another chat of equal or lower permissions, identifying the sender. Idle starts a turn. While busy, auto (default) steers or queues, steer only steers, queue waits its turn, restart interrupts and starts over.',
      message: 'Message',
    },
    wait: {
      title: 'Wait for a chat',
      description: (defaultMs: number, maxMs: number) =>
        `Wait for turn end or a pending approval or question. Returns state and last turn reply. timeoutMs defaults to ${defaultMs}, max ${maxMs}. timedOut means still running. Skip for subtasks.`,
    },
    interrupt: {
      title: 'Interrupt a chat',
      description: 'Stops the running turn of another chat, along with its child chats.',
    },
    launch: {
      title: 'Start a chat',
      description:
        'Start a regular project chat with a first message identifying the sender. Defaults to your agent, model, effort and permissions. No escalation, parent link or automatic reply.',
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
        'Answer question cards from your descendants only. Supply answers in order with picked (option labels) or other (free text). approvalId defaults to the first question card. Only the user can approve.',
    },
    climbOnly: (name: string) => `Improver and reviewer chats in a hill climb cannot use ${name}`,
    badMode: (mode: string) => `No mode ${mode}; available: auto, steer, queue, restart`,
    noTool: (name: string) => `No tool ${name}`,
  },
})
