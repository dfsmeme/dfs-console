import type { PlayerRef } from '@remotion/player'
import type { SyntheticEvent } from 'react'

export type Gesture = SyntheticEvent | Event

type PlaybackControls = Pick<PlayerRef, 'isPlaying' | 'play' | 'pause'>

export function playFromGesture(player: PlaybackControls, gesture: Gesture | undefined) {
  player.play(gesture as SyntheticEvent | undefined)
}

export function togglePlayback(player: PlaybackControls, gesture: Gesture) {
  if (player.isPlaying()) player.pause()
  else playFromGesture(player, gesture)
}
