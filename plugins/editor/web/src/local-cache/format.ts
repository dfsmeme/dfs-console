const KB = 1024
const MB = KB * 1024
const GB = MB * 1024

export function formatBytes(bytes: number) {
  if (bytes >= GB) return `${(bytes / GB).toFixed(2)} GB`
  if (bytes >= MB) return `${(bytes / MB).toFixed(1)} MB`
  return `${Math.ceil(bytes / KB)} KB`
}
