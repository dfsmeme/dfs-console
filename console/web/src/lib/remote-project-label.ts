import type { RemoteProjectRef } from '../../../shared/api'

export function remoteMachineName({ machine, fingerprint }: RemoteProjectRef) {
  const suffix = ` · ${fingerprint}`
  return fingerprint && machine.endsWith(suffix) ? machine.slice(0, -suffix.length) : machine
}

export function remoteProjectName(label: string, remote: RemoteProjectRef) {
  const prefix = `${remote.machine} / `
  return label.startsWith(prefix) ? label.slice(prefix.length) : label
}

export function remoteProjectLabel(label: string, remote: RemoteProjectRef) {
  if (!remote.fingerprint) return label
  const includesMachine = remoteProjectName(label, remote) !== label
  if (includesMachine && remoteMachineName(remote) !== remote.machine) return label
  return `${label} · ${remote.fingerprint}`
}
