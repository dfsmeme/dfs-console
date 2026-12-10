export const ELECTRON_NODE_ENV = 'ELECTRON_RUN_AS_NODE'

export const NODE_COMMAND = 'node'

export interface NodeRuntime {
  command: string
  env: Record<string, string>
}

type Env = Record<string, string | undefined>

export function takeNodeRuntime(env: Env, execPath: string = process.execPath): NodeRuntime {
  const electron = Boolean(env[ELECTRON_NODE_ENV])
  delete env[ELECTRON_NODE_ENV]
  return { command: execPath, env: electron ? { [ELECTRON_NODE_ENV]: '1' } : {} }
}

export function runtimeCommand(command: string, runtime: NodeRuntime): NodeRuntime {
  return command === NODE_COMMAND ? runtime : { command, env: {} }
}
