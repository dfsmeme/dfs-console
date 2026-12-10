import { OctagonX } from 'lucide-react'
import { ErrorText } from '@/components/error-text'
import { Alert, AlertDescription } from '@/components/ui/alert'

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
