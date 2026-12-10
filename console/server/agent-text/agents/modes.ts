import { bilingual } from '@dfs/contracts'

export const modesAgentText = bilingual({
  zh: {
    sandboxNote:
      '关于权限：沙箱是只读的时候（工作台的权限模式「每次询问」），文件照常能改。要改文件就直接用 apply_patch（它是改文件，不算跑命令）：每个补丁都会先给用户看、批准后写入。不要因为沙箱只读就不改，也不要让用户换权限模式。要写文件、联网的命令在只读沙箱里跑不成，需要时带上 sandbox_permissions: "require_escalated" 申请，由用户批准。读文件、搜索照常直接跑。',
  },
  en: {
    sandboxNote:
      'About permissions: when the sandbox is read-only (the console permission mode "Ask every time"), you can still edit files. To edit a file, use apply_patch directly (it edits files and does not count as running a command): each patch is shown to the user and written after they approve it. Do not skip an edit because the sandbox is read-only, and do not ask the user to change the permission mode. Commands that write files or use the network cannot run in the read-only sandbox; when you need one, request it with sandbox_permissions: "require_escalated" and the user approves it. Reading files and searching run directly as usual.',
  },
})
