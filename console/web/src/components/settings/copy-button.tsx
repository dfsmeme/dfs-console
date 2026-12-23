import { IconAction } from '@dfs/ui/components/icon-action'
import { Button } from '@dfs/ui/components/ui/button'
import { copyText } from '@dfs/ui/lib/clipboard'
import { Check, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { copyButtonCopy } from '../../copy/components/settings/copy-button'
import { useCopy } from '../../lib/language'

export function CopyButton({ text, label, compact = false }: { text: string; label: string; compact?: boolean }) {
  const tx = useCopy(copyButtonCopy)

  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])
  const copy = () => void copyText(text).then(setCopied)
  if (compact)
    return (
      <IconAction
        label={copied ? tx.copied : label}
        hint={copied ? tx.copied : tx.copy}
        onClick={copy}
        data-copy={label}
      >
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </IconAction>
    )
  return (
    <Button variant="outline" size="sm" onClick={copy} aria-label={label} data-copy={label}>
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      {copied ? tx.copied : tx.copy}
    </Button>
  )
}
