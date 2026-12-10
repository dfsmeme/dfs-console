import type { EffectBrief } from '@dfs/contracts'
import { ChevronDown, Sparkles, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { FailureText } from '@/components/failure-detail'
import { Button } from '@/components/ui/button'
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '@/components/ui/menu'
import { effectCoverUrl, fetchEffects } from '@/lib/api'
import type { EffectsResponse } from '../../../shared/api'
import { effectPickerCopy } from '../copy/board/effect-picker'
import { useCopy } from '../lib/language'
import type { CommentEffect } from './comments'

export function useEffects(open: boolean) {
  const [effects, setEffects] = useState<EffectsResponse | null>(null)
  useEffect(() => {
    if (!open) return
    let live = true
    fetchEffects()
      .then((next) => {
        if (live) setEffects(next)
      })
      .catch((error: Error) => {
        if (live) setEffects({ ok: false, error: error.message, effects: [] })
      })
    return () => {
      live = false
    }
  }, [open])
  return effects
}

function EffectCover({ effect }: { effect: EffectBrief }) {
  return (
    <span className="flex aspect-9/16 w-7 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-muted">
      {effect.cover ? (
        <img src={effectCoverUrl(effect.id)} alt="" className="size-full object-cover" loading="lazy" />
      ) : (
        <Sparkles className="size-3.5 text-muted-foreground" />
      )}
    </span>
  )
}

export function EffectPicker({
  effects,
  value,
  onChange,
}: {
  effects: EffectsResponse | null
  value: CommentEffect | null
  onChange: (effect: CommentEffect | null) => void
}) {
  const copy = useCopy(effectPickerCopy)

  const list = effects?.effects ?? []
  const empty = effects?.ok === true && list.length === 0
  return (
    <div className="flex min-w-0 flex-col gap-1" data-testid="comment-effect">
      <div className="flex min-w-0 items-center gap-2">
        <span className="shrink-0 text-muted-foreground text-sm">{copy.reference}</span>
        <Menu>
          <MenuTrigger
            render={
              <Button
                variant="outline"
                size="sm"
                className="min-w-0 max-w-full justify-between"
                disabled={effects === null || list.length === 0}
                data-testid="comment-effect-pick"
              >
                <span className="min-w-0 truncate">
                  {value ? copy.named(value.name) : effects === null ? copy.loading : empty ? copy.empty : copy.none}
                </span>
                <ChevronDown />
              </Button>
            }
          />
          <MenuPopup align="start" className="max-h-80 w-[min(22rem,calc(100vw-2rem))]">
            {list.map((effect) => (
              <MenuItem
                key={effect.id}
                className="items-start gap-2"
                onClick={() => onChange({ id: effect.id, name: effect.name })}
                data-testid="comment-effect-option"
              >
                <EffectCover effect={effect} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{effect.name}</span>
                  {effect.summary ? (
                    <span className="line-clamp-2 text-muted-foreground text-xs">{effect.summary}</span>
                  ) : null}
                </span>
              </MenuItem>
            ))}
          </MenuPopup>
        </Menu>
        {value ? (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={copy.noReference}
            onClick={() => onChange(null)}
            data-testid="comment-effect-clear"
          >
            <X />
          </Button>
        ) : null}
      </div>
      {effects && !effects.ok ? (
        <FailureText
          message={effects.error ?? ''}
          fallback={copy.cantConnect}
          className="text-muted-foreground text-xs"
        />
      ) : null}
    </div>
  )
}
