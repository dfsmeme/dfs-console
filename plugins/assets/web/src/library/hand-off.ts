import { copyOf } from '@dfs/contracts'
import { handOffCopy } from '../copy/library/hand-off'

export { assetCard as assetHandoff } from '../../../shared/hand-off'

export const HANDED_OFF_TITLE = (): string => copyOf(handOffCopy).handedOff
