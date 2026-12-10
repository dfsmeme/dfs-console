import { type EffectWhich, effectCoverUrl, effectDemoUrl } from './api'

export function DemoVideo({
  effectId,
  which,
  stamp,
  className = '',
}: {
  effectId: string
  which: EffectWhich
  stamp: number | string
  className?: string
}) {
  return (
    <video
      key={`${JSON.stringify(which)}:${stamp}`}
      src={effectDemoUrl(effectId, which, stamp)}
      poster={effectCoverUrl(effectId, which, stamp)}
      controls
      loop
      muted
      playsInline
      preload="metadata"
      className={`aspect-[9/16] max-h-[70svh] w-full rounded-lg border bg-black object-contain ${className}`}
      data-effect-demo-video
    />
  )
}
