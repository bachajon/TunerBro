// SPDX-License-Identifier: AGPL-3.0-or-later
export const YOTAFLASH_CLASSIC = 3

const palettes = [
  [
    [68, 27, 87],
    [59, 82, 129],
    [33, 145, 140],
    [94, 201, 98],
    [239, 225, 78],
  ],
  [
    [17, 59, 89],
    [16, 103, 138],
    [62, 149, 170],
    [146, 201, 204],
    [223, 237, 226],
  ],
]
const heatCache = new Map<number, { backgroundColor: string; color: string }>()
export function heat(t: number, palette = 0) {
  t = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0))
  if (palette === YOTAFLASH_CLASSIC) {
    return { backgroundColor: `hsl(${220 - 220 * t} 70% 40% / 0.55)`, color: 'var(--text)' }
  }
  const bucket = Math.round(t * 255)
  const id = palette * 256 + bucket,
    cached = heatCache.get(id)
  if (cached) return cached
  t = bucket / 255
  const colors = palettes[palette] ?? palettes[0],
    u = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0)) * (colors.length - 1)
  const i = Math.min(colors.length - 2, Math.floor(u)),
    f = u - i
  let rgb = colors[i].map((v, j) => Math.round(v + (colors[i + 1][j] - v) * f))
  if (palette === 2) {
    const hue = (220 - 220 * Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0))) / 30
    const channel = (n: number) => {
      const k = (n + hue) % 12
      return Math.round(255 * (0.43 - 0.43 * 0.78 * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
    }
    rgb = [channel(0), channel(8), channel(4)]
  }
  const lum = rgb
    .map((v) => v / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  const color = {
    backgroundColor: 'rgb(' + rgb.join(',') + ')',
    color:
      0.2126 * lum[0] + 0.7152 * lum[1] + 0.0722 * lum[2] > Math.sqrt(0.0525) - 0.05
        ? '#000'
        : '#fff',
  }
  heatCache.set(id, color)
  return color
}

export function tableHeat(
  value: number,
  low: number,
  high: number,
  palette: number,
  flag: boolean,
) {
  if (palette === YOTAFLASH_CLASSIC) {
    if (flag) return heat(value ? 0.6 : 0.2, palette)
    if (high === low) return heat(0.5, palette)
  }
  return heat((value - low) / (high - low || 1), palette)
}

// YotaFlash lights its opaque surface separately from its translucent table cells.
// Slopes are changes in normalized Z over the normalized X and Y axes.
export function yotaSurfaceColor(t: number, slopeX: number, slopeY: number) {
  const x = slopeX * 0.62,
    y = slopeY * 0.62
  const light = Math.max(0, (0.42 * x + 0.5 * y + 0.76) / Math.hypot(x, y, 1))
  return `hsl(${220 - 220 * t} 78% ${26 + 30 * light}%)`
}

export function yotaSeriesColor(index: number, count: number, overlay: boolean) {
  if (overlay || count <= 8) return `hsl(${(index * 360) / count + 200} 80% 62%)`
  return `hsl(${220 - (220 * index) / (count - 1)} 78% 58%)`
}
