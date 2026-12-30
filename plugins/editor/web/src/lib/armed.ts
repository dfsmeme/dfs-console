import { copyOf } from '@dfs/contracts'
import { armedCopy } from '../copy/lib/armed'

export function armedLabel(action: string, left: number) {
  return left > 0 ? copyOf(armedCopy).confirmLeft(action, left) : copyOf(armedCopy).confirm(action)
}
