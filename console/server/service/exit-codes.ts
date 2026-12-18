export const BUSY_EXIT = 2

export const CONFIRM_EXIT = 5

export const HANDOFF_EXIT = 20

export function resumeExitLine(code: number | null, signal: NodeJS.Signals | null, hint: string) {
  const status = signal ?? `exit ${code}`
  return code === HANDOFF_EXIT ? status : `${status} ${hint}`
}
