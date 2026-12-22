export const NEUTRAL_WARMTH = 6500

function kelvinChannels(kelvin: number): [number, number, number] {
  const t = kelvin / 100
  const red = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592
  const green = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492
  const blue = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307
  return [red, green, blue]
}

const NEUTRAL = kelvinChannels(NEUTRAL_WARMTH)

export function lightColor(color: string, warmth: number): string {
  const tint = kelvinChannels(warmth)
  const channels = tint.map((value, i) => {
    const base = parseInt(color.slice(1 + i * 2, 3 + i * 2), 16)
    const mixed = Math.round((base * Math.max(0, value)) / NEUTRAL[i]!)
    return Math.min(255, mixed).toString(16).padStart(2, '0')
  })
  return `#${channels.join('')}`
}
