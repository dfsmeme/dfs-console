import type { PickEvent } from '@dfs/ui/components/table-cells'
import { type FieldNames, UnreadMark as SharedMark, SinceSeen as SharedSinceSeen } from '@dfs/ui/components/unread'
import { useCopy } from '@dfs/ui/lib/language'
import type { UnreadField, UnreadView } from '../../../shared/api'
import { unreadCopy } from '../copy/board/unread'

function useNames(): FieldNames<UnreadField> {
  return useCopy(unreadCopy).fields
}

export function UnreadMark({ own, onPick }: { own: UnreadView | null; onPick: (event: PickEvent) => void }) {
  return <SharedMark own={own} names={useNames()} onPick={onPick} />
}

export function SinceSeen({ unread }: { unread: UnreadView | null }) {
  return <SharedSinceSeen unread={unread} names={useNames()} />
}
