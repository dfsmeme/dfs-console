import { Button } from './ui/button'
export function ClaimNotes({ offer }: { offer: { label: string; claim: () => Promise<void> } | null }) {
  return offer ? (
    <Button size="sm" variant="outline" onClick={() => void offer.claim()}>
      {offer.label}
    </Button>
  ) : null
}
