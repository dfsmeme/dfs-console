import type { EditBox, EditCanvas } from '@dfs/contracts'

export type Corner = 'nw' | 'ne' | 'sw' | 'se'

const SMALLEST = 16

function pulled(at: number, size: number, room: number, within: number) {
  const targets = [0, (room - size) / 2, room - size]
  return targets.find((target) => Math.abs(target - at) <= within) ?? at
}

export function movedBox(box: EditBox, dx: number, dy: number, canvas: EditCanvas, within: number): EditBox {
  return {
    ...box,
    x: Math.round(pulled(box.x + dx, box.width, canvas.width, within)),
    y: Math.round(pulled(box.y + dy, box.height, canvas.height, within)),
  }
}

export function resizedBox(box: EditBox, corner: Corner, dx: number, dy: number, keepShape: boolean): EditBox {
  const right = corner.endsWith('e')
  const bottom = corner.startsWith('s')
  let width = Math.max(SMALLEST, box.width + (right ? dx : -dx))
  let height = Math.max(SMALLEST, box.height + (bottom ? dy : -dy))
  if (keepShape) {
    const scale = Math.max(width / box.width, height / box.height)
    width = box.width * scale
    height = box.height * scale
  }
  width = Math.round(width)
  height = Math.round(height)
  return {
    x: right ? box.x : Math.round(box.x + box.width - width),
    y: bottom ? box.y : Math.round(box.y + box.height - height),
    width,
    height,
  }
}
