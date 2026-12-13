// SPDX-License-Identifier: AGPL-3.0-or-later
/** Draw the value axis at the left edge of a projected surface. Coordinates are in CSS pixels. */
export function drawHeightAxis(
  ctx: CanvasRenderingContext2D,
  x: number,
  bottom: number,
  top: number,
  label: string,
  color: string,
  stroke = color,
) {
  ctx.save()
  ctx.strokeStyle = stroke
  ctx.fillStyle = color
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(x, bottom)
  ctx.lineTo(x, top)
  for (const y of [bottom, (top + bottom) / 2, top]) {
    ctx.moveTo(x - 3, y)
    ctx.lineTo(x + 3, y)
  }
  ctx.stroke()
  ctx.textAlign = 'left'
  ctx.fillText(label, Math.max(4, x - 3), top - 5)
  ctx.restore()
}
