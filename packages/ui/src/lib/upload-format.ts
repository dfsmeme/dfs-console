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

export interface UploadBatchView extends UploadBatchSummary {
  sampleMs?: number
  sendingId?: string
  verifying?: string
  awaitingSummary?: boolean
  handingOff?: boolean
}

export interface UploadTotals {
  done: number
  total: number
  failed: number
  received: number
  bytes: number
  speed: number
  remainingBytes: number
  sampled: boolean
  active: boolean
  paused: boolean
}

export function uploadTotals(batches: readonly UploadBatchView[]): UploadTotals {
  const totals: UploadTotals = {
    done: 0,
    total: 0,
    failed: 0,
    received: 0,
    bytes: 0,
    speed: 0,
    remainingBytes: 0,
    sampled: true,
    active: false,
    paused: false,
  }
  for (const batch of batches) {
    totals.done += batch.counts.done
    totals.total += batch.counts.total
    totals.failed += batch.counts.failed
    totals.received += batch.bytes.received
    totals.bytes += batch.bytes.total
    if (batch.state === 'active' && batch.counts.queued > 0) {
      totals.active = true
      if (batch.speed > 0 && batch.bytes.total > batch.bytes.received) {
        totals.speed += batch.speed
        totals.remainingBytes += batch.bytes.total - batch.bytes.received
        if ((batch.sampleMs ?? 0) < REMAINING_AFTER_MS) totals.sampled = false
      }
    }
    if (batch.counts.paused > 0) totals.paused = true
  }
  return totals
}

export function remainingSeconds(totals: UploadTotals) {
  if (totals.speed <= 0 || !totals.sampled) return null
  return totals.remainingBytes / totals.speed
}
