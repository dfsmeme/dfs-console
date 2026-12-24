import { CODEX_PLUGIN_CHANGES, type CodexPluginChange, type CodexPluginStatus } from '@dfs/contracts/desktop'

type Action = CodexPluginChange | 'status' | 'refresh'

export interface CodexPluginOptions {
  run: (action: Action) => Promise<string>
  log: (line: string) => void
}

export function codexPluginActions({ run, log }: CodexPluginOptions) {
  let last: Promise<unknown> = Promise.resolve()
  const inTurn = (action: Action) => {
    const next = last.then(async () => JSON.parse(await run(action)) as CodexPluginStatus)
    last = next.catch(() => {})
    return next
  }
  return {
    act: async (value: unknown) => {
      const action = value === 'status' ? value : CODEX_PLUGIN_CHANGES.find((change) => change === value)
      if (!action) throw new Error('codex-plugin')
      return inTurn(action)
    },
    refresh: () =>
      inTurn('refresh').then(
        () => {},
        (error: Error) => log(error.message),
      ),
  }
}
