export interface Fiber {
  tag: number
  key?: unknown
  type: unknown
  elementType: unknown
  memoizedProps: unknown
  stateNode: unknown
  return: Fiber | null
  child: Fiber | null
  sibling: Fiber | null
  _debugOwner?: unknown
}

const FIBER_KEY = '__reactFiber$'
const CONTAINER_KEY = '__reactContainer$'
const HOST_ROOT_TAG = 3
const WALK_LIMIT = 4000
const TREE_LIMIT = 200_000

export function fiberOf(node: Node): Fiber | null {
  for (const key of Object.keys(node)) {
    if (key.startsWith(FIBER_KEY)) return (node as unknown as Record<string, Fiber>)[key] ?? null
  }
  return null
}

export function isHostFiber(fiber: Fiber) {
  return typeof fiber.type === 'string' && typeof fiber.stateNode === 'object' && fiber.stateNode !== null
}

export function ownerOf(fiber: Fiber): Fiber | null {
  const owner = fiber._debugOwner
  if (!owner || typeof owner !== 'object' || !('memoizedProps' in owner) || !('return' in owner)) return null
  return owner as Fiber
}

export function hostElements(fiber: Fiber): Element[] {
  if (isHostFiber(fiber)) return [fiber.stateNode as Element]
  const found: Element[] = []
  const stack: Fiber[] = []
  for (let child = fiber.child; child; child = child.sibling) stack.push(child)
  let visited = 0
  while (stack.length && visited++ < WALK_LIMIT) {
    const current = stack.shift() as Fiber
    if (isHostFiber(current)) {
      found.push(current.stateNode as Element)
      continue
    }
    const children: Fiber[] = []
    for (let child = current.child; child; child = child.sibling) children.push(child)
    stack.unshift(...children)
  }
  return found
}

export function findInSubtree(fiber: Fiber, match: (candidate: Fiber) => boolean): Fiber | null {
  const stack: Fiber[] = []
  for (let child = fiber.child; child; child = child.sibling) stack.push(child)
  let visited = 0
  while (stack.length && visited++ < WALK_LIMIT) {
    const current = stack.shift() as Fiber
    if (match(current)) return current
    const children: Fiber[] = []
    for (let child = current.child; child; child = child.sibling) children.push(child)
    stack.unshift(...children)
  }
  return null
}

function currentRoot(hostRoot: Fiber | null): Fiber | null {
  const root = hostRoot?.stateNode as { current?: Fiber } | null | undefined
  return root?.current ?? hostRoot
}

export function containerRootOf(container: Node): Fiber | null {
  for (const key of Object.keys(container)) {
    if (key.startsWith(CONTAINER_KEY)) return currentRoot((container as unknown as Record<string, Fiber>)[key] ?? null)
  }
  return null
}

export function rootOf(node: Node): Fiber | null {
  let fiber = fiberOf(node)
  for (let step = 0; fiber && step < TREE_LIMIT; step++) {
    if (fiber.tag === HOST_ROOT_TAG) return currentRoot(fiber)
    fiber = fiber.return
  }
  return null
}

export function walkFibers<T>(root: Fiber, context: T, enter: (fiber: Fiber, context: T) => T) {
  const stack: [Fiber, T][] = []
  const pushChildren = (parent: Fiber, inherited: T) => {
    const children: Fiber[] = []
    for (let child = parent.child; child; child = child.sibling) children.push(child)
    for (let index = children.length - 1; index >= 0; index--) stack.push([children[index] as Fiber, inherited])
  }
  pushChildren(root, context)
  for (let visited = 0; stack.length && visited < TREE_LIMIT; visited++) {
    const [fiber, inherited] = stack.pop() as [Fiber, T]
    pushChildren(fiber, enter(fiber, inherited))
  }
}
