import { BusyButton } from '@dfs/ui/components/busy-button'
import { Check, X } from 'lucide-react'
import { memo } from 'react'
import type { ApprovalDecision } from '../../../../shared/api'
import { approvalActionsCopy } from '../../copy/components/chat/approval-actions'
import { useCopy } from '../../lib/language'

interface ApprovalActionsProps {
  approvalId: string
  isResponding: boolean
  disabled?: boolean
  onRespond: (approvalId: string, decision: ApprovalDecision) => void
}

export const ApprovalActions = memo(function ApprovalActions({
  approvalId,
  isResponding,
  disabled = false,
  onRespond,
}: ApprovalActionsProps) {
  const copy = useCopy(approvalActionsCopy)

  const blocked = disabled || isResponding
  const respond = (decision: ApprovalDecision) => {
    if (!blocked) onRespond(approvalId, decision)
  }
  return (
    <div className="chat-approval-actions flex min-w-0 max-w-full flex-wrap items-center gap-2" data-approval-actions>
      <BusyButton loading={isResponding} disabled={disabled} onClick={() => respond('accept')}>
        <Check className="@max-[18rem]/messages:hidden" />
        {copy.approve}
      </BusyButton>
      <BusyButton variant="outline" disabled={blocked} onClick={() => respond('decline')}>
        <X className="@max-[18rem]/messages:hidden" />
        {copy.decline}
      </BusyButton>
    </div>
  )
})
