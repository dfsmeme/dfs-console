import { copyOf, type PickComposition } from '@dfs/contracts'
import { type EffectChoice, EffectPicker, useEffects } from '@dfs/ui/components/effect-picker'
import { useCopy } from '@dfs/ui/lib/language'
import { Sparkles } from 'lucide-react'
import { useState } from 'react'
import { NoteBox } from '@/editor/note-box'
import { motionLines, stageNote } from '@/editor/staged-notes'
import { composeInHost } from '@/lib/host'
import { boxedShot, STILL_MAX_EDGE, type Still } from '@/pick/shot'
import { stagedNotesAgentText } from '../agent-text/editor/staged-notes'
import { motionNoteAgentText } from '../agent-text/timeline/motion-note'
import { motionNoteCopy } from '../copy/timeline/motion-note'
import type { MotionNoteTarget } from './motions'
import type { Moment } from './panels'

export interface MotionNoteProps {
  motion: MotionNoteTarget
  frame: number
  composition: PickComposition
  momentAt: (frame: number) => Moment
  still: (frame: number) => Promise<Still>
  onClose: () => void
}

function motionSource(motion: MotionNoteTarget, effect: EffectChoice | null) {
  return { kind: 'motion' as const, id: motion.id, text: motion.text, range: motion.range, effect }
}

export function MotionNote({ motion, frame, composition, momentAt, still, onClose }: MotionNoteProps) {
  const copy = useCopy(motionNoteCopy)
  const [effect, setEffect] = useState<EffectChoice | null>(null)
  const effects = useEffects(true)
  const moment = momentAt(frame)
  const image = () =>
    still(frame).then((result) =>
      result.ok ? boxedShot(result.image, null, composition, STILL_MAX_EDGE).catch(() => null) : null,
    )

  const send = async (request: string) => {
    const shot = await image()
    const say = copyOf(motionNoteAgentText)
    const lines = motionLines(motionSource(motion, effect)).map((line) => line.trim())
    const text = [
      effect ? `${say.intro}\n${copyOf(stagedNotesAgentText).effectIntro.trim()}` : say.intro,
      say.composition(composition.id),
      ...lines,
      say.at(moment.where ?? moment.short ?? '', moment.time, (frame / (composition.fps || 30)).toFixed(2)),
      shot ? say.withImage : say.noImage,
    ].join('\n')
    await composeInHost({ title: copy.title(motion.id), text, draft: request.trim(), images: shot ? [shot] : [] })
  }

  const stage = async (request: string) => {
    stageNote(
      {
        composition: { id: composition.id, width: composition.width, height: composition.height, fps: composition.fps },
        frame,
        where: moment.where,
        short: moment.short,
        time: moment.time,
        request,
        source: motionSource(motion, effect),
        image: null,
      },
      image(),
    )
  }

  return (
    <NoteBox
      label={copy.addNote}
      testId="motion"
      icon={<Sparkles />}
      title={copy.title(motion.id)}
      subtitle={[motion.range, motion.text].filter(Boolean).join(' · ')}
      extra={<EffectPicker effects={effects} value={effect} onChange={setEffect} />}
      onSend={send}
      onStage={stage}
      onClose={onClose}
    />
  )
}
