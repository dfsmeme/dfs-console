import { bilingual } from '@dfs/contracts'

export const saveText = bilingual({
  zh: {
    what: '把当前项目里的图片、视频、音频收进素材库，回素材 ID。拷一份，原文件不动；内容已在库里的不重复收，给回已有的那个。',
    when: '只在负责人说了要进素材库，或者这个文件要关联到分镜时收；中间产物不收。',
    after:
      '文件名就是素材名，先起好名字再收。关联分镜用回的素材 ID；分镜里已经指着工程文件的不会自动换，要告诉负责人。',
    slow: '没收完时回进度，用同样的参数再调接着等。',
    paths: (limit: number) => `项目目录里的路径，如 public/covers/01.png；一次最多 ${limit} 个，不能给文件夹`,
    wait: (standard: number, limit: number) => `没收完时最多等多少秒（默认 ${standard}，最多 ${limit}）`,
    needPaths: (limit: number) => `paths 要给 1 到 ${limit} 个文件路径`,
    badWait: 'wait_seconds 要是不小于 0 的数字',
    noProject: '这个对话没有当前项目，收不了',
    worktree: '这个对话在工作树里，文件还没合回工程，收不了。合回工程以后，在工程的对话里再收',
    unknownThread: '查不到这个对话是不是在工作树里，没有收。稍后再试',
    added: (count: number) => `收进 ${count} 个：`,
    stored: (count: number) => `已在素材库里 ${count} 个：`,
    refused: (count: number) => `没收 ${count} 个：`,
    stopped: (count: number) => `停止了，没收 ${count} 个，负责人没说就不要再收：`,
    left: (count: number) => `还没收完 ${count} 个：`,
    line: (path: string, id: string, name: string) => `${path} → ${id}（${name}）`,
    problem: (path: string, reason: string) => `${path}：${reason}`,
    progress: (done: string, total: string, tool: string) =>
      `正在收，已读 ${done} / ${total}。用同样的参数再调用 ${tool} 接着等。`,
    link: (link: string) => `素材的 link：${link}，<ID> 换成素材 ID`,
  },
  en: {
    what: "Save images, videos and audio from the current project into the asset library and return their asset IDs. Files are copied and the originals stay as they are; content already in the library isn't saved twice, you get the existing asset.",
    when: ' Only when the user asked for it to go into the asset library, or when the file is going to be linked to a panel; never for intermediate files.',
    after:
      ' The file name becomes the asset name, so name the file well first. Link panels with the returned asset ID; panels already pointing at the project file are not switched automatically, tell the user.',
    slow: " If it isn't finished it returns progress; call again with the same parameters to keep waiting.",
    paths: (limit: number) =>
      `Paths in the project folder, such as public/covers/01.png; at most ${limit} per call, no folders`,
    wait: (standard: number, limit: number) =>
      `How many seconds to wait at most if it isn't finished (default ${standard}, at most ${limit})`,
    needPaths: (limit: number) => `paths needs 1 to ${limit} file paths`,
    badWait: 'wait_seconds must be a number not less than 0',
    noProject: 'This chat has no current project, nothing can be saved',
    worktree:
      "This chat works in a worktree and its files aren't merged into the project yet, so they can't be saved. Save them from a project chat after merging",
    unknownThread: "Couldn't check whether this chat works in a worktree, nothing was saved. Try again in a moment",
    added: (count: number) => `Saved ${count}:`,
    stored: (count: number) => `Already in the asset library ${count}:`,
    refused: (count: number) => `Not saved ${count}:`,
    stopped: (count: number) => `Stopped, not saved ${count}; don't save them again unless the user asks:`,
    left: (count: number) => `Not finished ${count}:`,
    line: (path: string, id: string, name: string) => `${path} → ${id} (${name})`,
    problem: (path: string, reason: string) => `${path}: ${reason}`,
    progress: (done: string, total: string, tool: string) =>
      `Saving, read ${done} / ${total}. Call ${tool} again with the same parameters to keep waiting.`,
    link: (link: string) => `Asset link: ${link}, with <ID> replaced by the asset ID`,
  },
})
