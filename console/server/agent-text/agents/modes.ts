import { bilingual } from '@dfs/contracts'

export const modesAgentText = bilingual({
  zh: {
    nativeImage:
      '用户明确要求 Codex 原生生图时，按本轮实际提供的 image_gen 工具调用。若没有该工具，说明当前账号、模型或配置可能不支持。技能不能证明这项能力可用，不要自动换用其他服务。',
    consoleImage:
      '用户明确要求 Codex 原生生图时，说明工作台的 ChatGPT 套餐共享和 API key 接入都不会开启这项工具。可在工作台所在电脑的 Codex 设置中选用本机 Codex 登录，仍取决于账号、模型和配置。不要自动换用其他服务。',
    sandboxNote:
      '关于权限：沙箱是只读的时候（工作台的权限模式「每次询问」），文件照常能改。要改文件就直接用 apply_patch（它是改文件，不算跑命令）：每个补丁都会先给用户看、批准后写入。不要因为沙箱只读就不改，也不要让用户换权限模式。要写文件、联网的命令在只读沙箱里跑不成，需要时带上 sandbox_permissions: "require_escalated" 申请，由用户批准。读文件、搜索照常直接跑。',
  },
  en: {
    nativeImage:
      'When the user explicitly requests native Codex image generation, use the image_gen tool offered this turn. If absent, explain that the current account, model or configuration may lack support. A skill does not establish availability. Do not switch services automatically.',
    consoleImage:
      'When the user explicitly requests native Codex image generation, explain that neither ChatGPT plan sharing nor an API key in this console enables that tool. Local Codex sign-in is available in Codex settings on the host computer. Support depends on account, model and configuration. Do not switch services automatically.',
    sandboxNote:
      'About permissions: when the sandbox is read-only (the console permission mode "Ask every time"), you can still edit files. To edit a file, use apply_patch directly (it edits files and does not count as running a command): each patch is shown to the user and written after they approve it. Do not skip an edit because the sandbox is read-only, and do not ask the user to change the permission mode. Commands that write files or use the network cannot run in the read-only sandbox; when you need one, request it with sandbox_permissions: "require_escalated" and the user approves it. Reading files and searching run directly as usual.',
  },
})
