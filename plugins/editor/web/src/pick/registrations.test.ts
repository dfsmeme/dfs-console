import { Html5Audio, OffthreadVideo, Sequence } from 'remotion'
import { describe, expect, it } from 'vitest'
import { SequenceContext } from '@/remotion/internals'
import type { Fiber } from './fiber'
import { mediaKey, registrationSources, sameSource, sourceKey } from './registrations'
import { type JsxSource, recordSource } from './sources'

const ROOT = '/work/video/remotion/src'

function fiber(type: unknown, props: Record<string, unknown> = {}): Fiber {
  return {
    tag: 0,
    type,
    elementType: type,
    memoizedProps: props,
    stateNode: typeof type === 'string' ? {} : null,
    return: null,
    child: null,
    sibling: null,
  }
}

function source(file: string, line: number, column = 5): JsxSource {
  return { fileName: `${ROOT}/${file}`, lineNumber: line, columnNumber: column }
}

function at(node: Fiber, file: string, line: number) {
  recordSource(node.memoizedProps, source(file, line))
  return node
}

function provider(id: string) {
  return fiber(SequenceContext, { value: { id } })
}

function Inner() {
  return null
}

function tree(parent: Fiber, ...children: Fiber[]) {
  let previous: Fiber | null = null
  for (const child of children) {
    child.return = parent
    if (previous) previous.sibling = child
    else parent.child = child
    previous = child
  }
  return parent
}

function scene() {
  const root = fiber(null)
  const roomSequence = at(fiber(Sequence, { from: 0 }), 'sound.tsx', 75)
  const roomInner = fiber(Inner)
  const roomProvider = provider('seq-room')
  const room = at(fiber(Html5Audio, { src: '/static/fx/room.wav' }), 'sound.tsx', 76)
  tree(roomSequence, tree(roomInner, tree(roomProvider, room)))

  const voice = at(fiber(Html5Audio, { src: '/static/voice/voice.wav', startFrom: 30 }), 'sound.tsx', 87)
  const trimProvider = provider('seq-trim')
  const innerAudio = fiber(Html5Audio, { src: '/static/voice/voice.wav' })
  tree(voice, tree(fiber(Inner), tree(trimProvider, innerAudio)))

  const div = at(fiber('div', { src: '/static/fx/room.wav' }), 'hook.tsx', 10)
  const clip = at(fiber(OffthreadVideo, { src: '/static/clips/m01.mp4' }), 'hook.tsx', 335)
  const sceneSequence = at(fiber(Sequence, {}), 'Film.tsx', 40)
  const sceneProvider = provider('seq-scene')
  tree(sceneSequence, tree(sceneProvider, div, clip))

  tree(root, roomSequence, voice, sceneSequence)
  return root
}

describe('代码位置：把渲染出来的 JSX 对到登记上', () => {
  const sources = registrationSources(scene())

  it('<Sequence> 对到它自己提供的那一层登记', () => {
    expect(sources.sequences.get('seq-room')).toEqual(source('sound.tsx', 75))
    expect(sources.sequences.get('seq-scene')).toEqual(source('Film.tsx', 40))
  })

  it('媒体按外层登记和 src 对上', () => {
    expect(sources.media.get(mediaKey('seq-room', '/static/fx/room.wav'))).toEqual(source('sound.tsx', 76))
    expect(sources.media.get(mediaKey('seq-scene', '/static/clips/m01.mp4'))).toEqual(source('hook.tsx', 335))
  })

  it('带 startFrom 的媒体：Remotion 在里面包了一层 Sequence，登记的外层是它，也对到写 <Audio> 的那一行', () => {
    expect(sources.media.get(mediaKey('seq-trim', '/static/voice/voice.wav'))).toEqual(source('sound.tsx', 87))
    expect(sources.sequences.get('seq-trim')).toEqual(source('sound.tsx', 87))
  })

  it('标签上的 src 不算媒体', () => {
    expect(
      [...sources.media.values()].some((entry) => entry.fileName.endsWith('hook.tsx') && entry.lineNumber === 10),
    ).toBe(false)
  })

  it('没有树时什么都没有', () => {
    const empty = registrationSources(null)
    expect(empty.sequences.size + empty.media.size).toBe(0)
  })

  it('比较和记号', () => {
    expect(sameSource(source('a.tsx', 1), source('a.tsx', 1))).toBe(true)
    expect(sameSource(source('a.tsx', 1), source('a.tsx', 2))).toBe(false)
    expect(sameSource(null, source('a.tsx', 1))).toBe(false)
    expect(sourceKey(source('a.tsx', 3, 7))).toBe(`${ROOT}/a.tsx:3:7`)
    expect(sourceKey(null)).toBeNull()
  })
})
