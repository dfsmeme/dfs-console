import { Button } from '@dfs/ui/components/ui/button'
import { copyText } from '@dfs/ui/lib/clipboard'
import { Check, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { copyButtonCopy } from '../../copy/components/settings/copy-button'
import { useCopy } from '../../lib/language'

export function CopyButton({ text, label }: { text: string; label: string }) {
  const tx = useCopy(copyButtonCopy)

  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => void copyText(text).then(setCopied)}
      aria-label={label}
      data-copy={label}
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      {copied ? tx.copied : tx.copy}
    </Button>
  )
}
