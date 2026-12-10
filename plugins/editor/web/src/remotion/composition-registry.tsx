import { memo, useEffect } from 'react'
import {
  type AnyComposition,
  CompositionManagerProvider,
  RemotionRootContexts,
  RenderAssetManagerProvider,
  useRegisteredCompositions,
} from './internals'

function CompositionReporter({ onChange }: { onChange: (compositions: AnyComposition[]) => void }) {
  const compositions = useRegisteredCompositions()
  useEffect(() => onChange(compositions), [compositions, onChange])
  return null
}

export const CompositionRegistry = memo(function CompositionRegistry({
  Root,
  onChange,
}: {
  Root: React.FC
  onChange: (compositions: AnyComposition[]) => void
}) {
  return (
    <CompositionManagerProvider
      onlyRenderComposition={null}
      currentCompositionMetadata={null}
      initialCompositions={[]}
      initialCanvasContent={null}
    >
      <RemotionRootContexts
        frameState={null}
        audioEnabled={false}
        videoEnabled={false}
        logLevel="info"
        numberOfAudioTags={0}
        audioLatencyHint="playback"
        previewSampleRate={null}
        _experimentalKeepAudioContextAlive={false}
      >
        <RenderAssetManagerProvider collectAssets={null}>
          <Root />
          <CompositionReporter onChange={onChange} />
        </RenderAssetManagerProvider>
      </RemotionRootContexts>
    </CompositionManagerProvider>
  )
})
