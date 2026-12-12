import { useCopy } from '@dfs/ui/lib/language'
import { MessageSquarePlus } from 'lucide-react'
import { NoteBox } from '@/editor/note-box'
import { type StagedComposition, stageNote } from '@/editor/staged-notes'
import { composeInHost } from '@/lib/host'
import { clipNoteCopy } from '../copy/timeline/clip-note'
import { clipHandoff, clipLines, clipPhrases, clipTitle } from './actions'
import { UNKNOWN_FILE } from './clip-menu-model'
import { momentAt, panelsOverlapping, panelsText } from './panels'
import { codeLocationOf, shortLocationText } from './references'
import { type ReferenceSource, useReferenceContext } from './use-reference-context'

export function ClipNote({
  onClose,
  composition,
  ...source
}: ReferenceSource & { composition: StagedComposition; onClose: () => void }) {
  const copy = useCopy(clipNoteCopy)

  const { roots, context } = useReferenceContext(source)
  const { item, panels, fps } = source
  const where = panelsText(context?.panels ?? panelsOverlapping(panels, item.from, item.to))
  const location = context?.at ?? codeLocationOf(item.at, roots)
  const subtitle = [where, location ? shortLocationText(location) : null].filter(Boolean).join(' · ')
  return (
    <NoteBox
      label={copy.hand}
      testId="clip"
      icon={<MessageSquarePlus />}
      title={
        context ? clipTitle(context) : copy.title(item.label, (item.from / fps).toFixed(2), (item.to / fps).toFixed(2))
      }
      subtitle={subtitle || null}
      blocked={context ? null : UNKNOWN_FILE()}
      phrases={clipPhrases()}
      onSend={async (request) => {
        if (context) await composeInHost(clipHandoff(context, request))
      }}
      onStage={async (request) => {
        if (!context) return
        const at = momentAt(panels, item.from, fps)
        stageNote({
          composition,
          frame: item.from,
          where: at.where,
          short: at.short,
          time: at.time,
          request,
          source: { kind: 'clip', title: clipTitle(context), lines: clipLines(context) },
          image: null,
        })
      }}
      onClose={onClose}
    />
  )
}
