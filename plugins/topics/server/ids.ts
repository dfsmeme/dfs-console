import { randomBytes } from 'node:crypto'

export function newId(prefix: 'src' | 'led' | 'otl' | 'mat' | 'tst') {
  return `${prefix}_${randomBytes(9).toString('base64url')}`
}
