import { Img, Sequence, Series } from 'remotion'
import { describe, expect, it } from 'vitest'
import { SequenceContext } from '@/remotion/internals'
import type { Fiber } from './fiber'
import {
  componentName,
  layerLabel,
  layersFrom,
  ownerComponents,
  registrationsOf,
  relativeLocation,
  sourceChain,
  unionBox,
} from './layers'
import { recordSource } from './sources'

const ROOT = '/work/video'

function fiber(type: unknown, props: Record<string, unknown> = {}, extra: Partial<Fiber> = {}): Fiber {
  return {
    tag: 0,
    type,
    elementType: type,
    memoizedProps: props,
    stateNode: typeof type === 'string' ? {} : null,
    return: null,
    child: null,
    sibling: null,
    ...extra,
  }
}

function at(fiberNode: Fiber, file: string, line: number, column = 1) {
  recordSource(fiberNode.memoizedProps, { fileName: `${ROOT}/${file}`, lineNumber: line, columnNumber: column })
  return fiberNode
}

function chain(...fibers: Fiber[]) {
  for (let index = 0; index < fibers.length - 1; index++) {
    const inner = fibers[index] as Fiber
    const outer = fibers[index + 1] as Fiber
    inner.return = outer
    outer.child ??= inner
  }
  return fibers
}

function Film() {
  return null
}
function HookScenes() {
  return null
}
function EqPlate() {
  return null
}
function Wrapper() {
  return null
}

function scene() {
  const film = fiber(Film)
  const filmFill = at(fiber('div', {}, { _debugOwner: film }), 'remotion/src/Film.tsx', 34, 5)
  const hook = at(fiber(HookScenes, {}, { _debugOwner: film }), 'remotion/src/Film.tsx', 39, 7)
  const plate = at(fiber(EqPlate, { T: 1 }, { _debugOwner: hook }), 'remotion/src/hook.tsx', 267, 7)
  const card = at(fiber('div', {}, { _debugOwner: plate }), 'remotion/src/hook.tsx', 373, 5)
  const wrapper = fiber('div', {}, { _debugOwner: null })
  const text = at(fiber('span', { children: '投流' }, { _debugOwner: plate }), 'remotion/src/hook.tsx', 383, 11)
  chain(text, wrapper, card, plate, hook, filmFill, film)
  return { film, filmFill, hook, plate, card, wrapper, text }
}

const locate = (source: Parameters<typeof relativeLocation>[0]) => relativeLocation(source, [ROOT])

describe('层', () => {
  it('从命中的节点往外，记下工程里写出来的标签和组件，最外是合成的组件', () => {
    const { film, text } = scene()
    const layers = layersFrom(text, Film)
    expect(layers.map((layer) => [layer.kind, layer.name, layer.at?.lineNumber ?? null])).toEqual([
      ['element', '<span>', 383],
      ['element', '<div>', 373],
      ['component', 'EqPlate', 267],
      ['component', 'HookScenes', 39],
      ['element', '<div>', 34],
      ['component', 'Film', null],
    ])
    expect(layers.at(-1)?.fiber).toBe(film)
  })

  it('对时间线用的代码位置：从选中的那层往外，合成的组件没有位置不算', () => {
    const layers = layersFrom(scene().text, Film)
    expect(sourceChain(layers, 2).map((source) => source.lineNumber)).toEqual([267, 39, 34])
    expect(sourceChain(layers, layers.length - 1)).toEqual([])
  })

  it('合成的组件被 Remotion 包了一层时，取它里面渲染的那个组件', () => {
    const wrapper = fiber(Wrapper)
    const film = fiber(Film, {}, { _debugOwner: wrapper })
    const inner = at(fiber('p', {}, { _debugOwner: film }), 'remotion/src/Film.tsx', 3)
    chain(inner, film, wrapper)
    const layers = layersFrom(inner, Wrapper)
    expect(layers.map((layer) => layer.name)).toEqual(['<p>', 'Film'])
    expect(layers.at(-1)?.fiber).toBe(film)
  })

  it('合成的组件按 elementType 认（lazy 包过的）', () => {
    const lazy = { $$typeof: Symbol.for('react.lazy') }
    const resolved = fiber(Film, {}, { elementType: lazy })
    const inner = at(fiber('p'), 'remotion/src/Film.tsx', 3)
    chain(inner, resolved)
    expect(layersFrom(inner, lazy).map((layer) => layer.name)).toEqual(['<p>', 'Film'])
  })

  it('组件上写了 name 的记下来当名字用（可交互写法、Sequence、CueVideo）；标签上的 name 属性不算', () => {
    expect(layerLabel(fiber(Sequence, { name: '问句标题' }))).toBe('问句标题')
    expect(layerLabel(fiber(Sequence, { name: '  ' }))).toBeNull()
    expect(layerLabel(fiber(Sequence, {}))).toBeNull()
    expect(layerLabel(fiber('input', { name: 'q' }))).toBeNull()
    const named = at(fiber(EqPlate, { name: '算式卡' }), 'remotion/src/hook.tsx', 267)
    expect(layersFrom(named, Film)[0]?.label).toBe('算式卡')
  })

  it('Remotion 的组件按导出名叫', () => {
    expect(componentName(fiber(Sequence))).toBe('Sequence')
    expect(componentName(fiber(Img))).toBe('Img')
    expect(componentName(fiber(Series.Sequence))).toBe('Series.Sequence')
    expect(componentName(fiber({ $$typeof: Symbol.for('react.memo'), type: EqPlate }))).toBe('EqPlate')
    expect(componentName(fiber(() => null))).toBe('组件')
  })
})

describe('所在组件', () => {
  it('沿写它的组件往外，每个记在哪用到、返回的 JSX 从哪开始，到合成的组件为止', () => {
    const { text } = scene()
    expect(ownerComponents(text, locate)).toEqual([
      {
        name: 'EqPlate',
        at: { file: 'remotion/src/hook.tsx', line: 267, column: 7 },
        returns: { file: 'remotion/src/hook.tsx', line: 373, column: 5 },
      },
      {
        name: 'HookScenes',
        at: { file: 'remotion/src/Film.tsx', line: 39, column: 7 },
        returns: { file: 'remotion/src/hook.tsx', line: 267, column: 7 },
      },
      { name: 'Film', at: null, returns: { file: 'remotion/src/Film.tsx', line: 34, column: 5 } },
    ])
  })

  it('路径相对视频工程根目录，根目录外的保留原样', () => {
    expect(locate({ fileName: `${ROOT}/remotion/src/a.tsx`, lineNumber: 2, columnNumber: 4 })).toEqual({
      file: 'remotion/src/a.tsx',
      line: 2,
      column: 4,
    })
    expect(relativeLocation({ fileName: '/elsewhere/a.tsx', lineNumber: 1, columnNumber: 1 }, [ROOT, '']).file).toBe(
      '/elsewhere/a.tsx',
    )
    expect(relativeLocation({ fileName: '/work/video2/a.tsx', lineNumber: 1, columnNumber: 1 }, [ROOT]).file).toBe(
      '/work/video2/a.tsx',
    )
  })
})

describe('对应的登记', () => {
  function provider(id: string) {
    return fiber(SequenceContext, { value: { id } })
  }

  it('组件自己里面的 Sequence、外面各层的 Sequence、按 src 登记的媒体', () => {
    const outer = provider('seq-outer')
    const inner = provider('seq-inner')
    const own = provider('img-own')
    const image = at(fiber(Img, { src: '/static/wall/t_001.jpg' }), 'remotion/src/hook.tsx', 343)
    const internals = fiber(() => null)
    image.child = internals
    internals.child = own
    own.child = fiber('img')
    chain(image, inner, outer)
    expect(registrationsOf(image)).toEqual({
      own: 'img-own',
      media: { src: '/static/wall/t_001.jpg', parent: 'seq-inner' },
      ancestors: ['seq-inner', 'seq-outer'],
    })
  })

  it('不往下找到别的层里去', () => {
    const plate = fiber(EqPlate)
    const child = at(fiber(HookScenes), 'remotion/src/hook.tsx', 1)
    plate.child = child
    child.child = provider('deep')
    expect(registrationsOf(plate).own).toBeNull()
  })
})

describe('框', () => {
  it('几个节点合起来，跳过没有大小的', () => {
    expect(
      unionBox([
        { x: 10, y: 20, width: 30, height: 10 },
        { x: 0, y: 0, width: 0, height: 0 },
        { x: 25, y: 5, width: 50, height: 10 },
      ]),
    ).toEqual({ x: 10, y: 5, width: 65, height: 25 })
    expect(unionBox([])).toBeNull()
  })
})
