import { z } from 'zod'

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const TIME_LENGTH = 10
const RANDOM_LENGTH = 16
const MAX_TIME = 2 ** 48 - 1

function encodeTime(time: number) {
  if (!Number.isInteger(time) || time < 0 || time > MAX_TIME) {
    throw new RangeError(`ULID timestamp out of range: ${time}`)
  }
  let encoded = ''
  let rest = time
  for (let i = 0; i < TIME_LENGTH; i++) {
    encoded = CROCKFORD[rest % 32] + encoded
    rest = Math.floor(rest / 32)
  }
  return encoded
}

function encodeRandom() {
  const bytes = crypto.getRandomValues(new Uint8Array(RANDOM_LENGTH))
  let encoded = ''
  for (const byte of bytes) encoded += CROCKFORD[byte % 32]
  return encoded
}

export function idTime(id: string): number | null {
  const encoded = id.slice(id.indexOf('_') + 1, id.indexOf('_') + 1 + TIME_LENGTH).toUpperCase()
  if (encoded.length !== TIME_LENGTH) return null
  let time = 0
  for (const char of encoded) {
    const digit = CROCKFORD.indexOf(char)
    if (digit < 0) return null
    time = time * 32 + digit
  }
  return time <= MAX_TIME ? time : null
}

function ulid(time: number) {
  return encodeTime(time) + encodeRandom()
}

export const ULID_PATTERN = '[0-7][0-9A-HJKMNP-TV-Z]{25}'
export const ASSET_ID_PATTERN = `ast_${ULID_PATTERN}`

export const ProjectId = z
  .string()
  .regex(new RegExp(`^prj_${ULID_PATTERN}$`))
  .brand<'ProjectId'>()

export type ProjectId = z.infer<typeof ProjectId>

export function newProjectId(time = Date.now()): ProjectId {
  return ProjectId.parse(`prj_${ulid(time)}`)
}

export const AssetId = z
  .string()
  .regex(new RegExp(`^${ASSET_ID_PATTERN}$`))
  .brand<'AssetId'>()

export type AssetId = z.infer<typeof AssetId>

export function newAssetId(time = Date.now()): AssetId {
  return AssetId.parse(`ast_${ulid(time)}`)
}

export function newStyleId(time = Date.now()) {
  return `sty_${ulid(time)}`
}

export function newEffectId(time = Date.now()) {
  return `eff_${ulid(time)}`
}

export function newCollectionId(time = Date.now()) {
  return `col_${ulid(time)}`
}
