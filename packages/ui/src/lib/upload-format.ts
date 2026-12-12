import { copyOf, type UploadBatchSummary } from '@dfs/contracts'
import { uploadsPanelCopy } from '../copy/components/uploads'
import { formatBytes } from './byte-size'

export const formatUploadBytes = formatBytes

export function formatUploadSpeed(bytesPerSecond: number) {
  return `${formatUploadBytes(bytesPerSecond)}/s`
}

export function formatUploadPercent(fraction: number) {
  return `${Math.floor(Math.max(0, Math.min(1, fraction)) * 100)}%`
}

export const REMAINING_AFTER_MS = 10_000

export function remainingText(seconds: number) {
  const copy = copyOf(uploadsPanelCopy)
  if (seconds < 60) return copy.remaining(copy.underMinute)
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return copy.remaining(copy.minutes(minutes))
  return copy.remaining(copy.hours(Math.floor(minutes / 60), minutes % 60))
}

export interface UploadTotals {
  done: number
  total: number
  failed: number
  received: number
  bytes: number
  speed: number
  active: boolean
  paused: boolean
}

export function uploadTotals(batches: readonly UploadBatchSummary[]): UploadTotals {
  const totals: UploadTotals = {
    done: 0,
    total: 0,
    failed: 0,
    received: 0,
    bytes: 0,
    speed: 0,
    active: false,
    paused: false,
  }
  for (const batch of batches) {
    totals.done += batch.counts.done
    totals.total += batch.counts.total
    totals.failed += batch.counts.failed
    totals.received += batch.bytes.received
    totals.bytes += batch.bytes.total
    totals.speed += batch.speed
    if (batch.counts.queued > 0) totals.active = true
    if (batch.counts.paused > 0) totals.paused = true
  }
  return totals
}

export function remainingSeconds(totals: Pick<UploadTotals, 'bytes' | 'received' | 'speed'>) {
  if (totals.speed <= 0) return null
  return (totals.bytes - totals.received) / totals.speed
}
