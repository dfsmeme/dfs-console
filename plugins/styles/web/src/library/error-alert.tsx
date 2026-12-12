import { ErrorText } from '@dfs/ui/components/error-text'
import { Alert, AlertDescription } from '@dfs/ui/components/ui/alert'
import { OctagonX } from 'lucide-react'

export function ErrorAlert({ text }: { text: string | null }) {
  if (!text) return null
  return (
    <Alert variant="error" className="text-left">
      <OctagonX />
      <AlertDescription className="text-destructive-foreground">
        <ErrorText text={text} />
      </AlertDescription>
    </Alert>
  )
}
