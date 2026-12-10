export function downsamplePeaks(peaks: number[], buckets: number) {
  if (peaks.length <= buckets) return peaks
  const result: number[] = []
  for (let index = 0; index < buckets; index++) {
    const from = Math.floor((index * peaks.length) / buckets)
    const to = Math.max(from + 1, Math.floor(((index + 1) * peaks.length) / buckets))
    let max = 0
    for (let at = from; at < to; at++) max = Math.max(max, peaks[at] ?? 0)
    result.push(max)
  }
  return result
}
