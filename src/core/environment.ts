import type { Level, LevelEnvironment, Vec3 } from './types.js'

export const ENVIRONMENT_RANGES: Record<keyof LevelEnvironment, readonly [min: number, max: number]> = {
  time: [0, 24],
  direction: [0, 360],
  sun: [0, 2],
  clouds: [0, 1],
  fog: [0, 1],
  ambient: [0, 2],
}

export const ENVIRONMENT_PRESETS: ReadonlyArray<{ id: string; label: string; environment: LevelEnvironment }> = [
  { id: 'morning', label: 'Morning', environment: { time: 8, direction: 30, sun: 1, clouds: 0.35, fog: 0.25, ambient: 1 } },
  { id: 'noon', label: 'Noon', environment: { time: 13, direction: 30, sun: 1, clouds: 0.4, fog: 0, ambient: 1 } },
  { id: 'sunset', label: 'Sunset', environment: { time: 17.5, direction: 30, sun: 1, clouds: 0.45, fog: 0.2, ambient: 1 } },
  { id: 'night', label: 'Night', environment: { time: 23, direction: 30, sun: 1, clouds: 0.2, fog: 0.15, ambient: 1 } },
  { id: 'overcast', label: 'Overcast', environment: { time: 12, direction: 30, sun: 1, clouds: 1, fog: 0.4, ambient: 1 } },
]

const HIGHEST_SUN = (70 * Math.PI) / 180

export function sunDirection({ time, direction }: Pick<LevelEnvironment, 'time' | 'direction'>): Vec3 {
  const elevation = HIGHEST_SUN * Math.sin(((time - 6) / 12) * Math.PI)
  const bearing = ((direction + (time - 12) * 15) * Math.PI) / 180
  return [Math.cos(elevation) * Math.sin(bearing), Math.sin(elevation), Math.cos(elevation) * Math.cos(bearing)]
}

export function turnSun(environment: LevelEnvironment, degrees: number, hours: number): LevelEnvironment {
  const wrap = (value: number, turn: number): number => Number((((value % turn) + turn) % turn).toFixed(2)) % turn
  return { ...environment, direction: wrap(environment.direction + degrees, 360), time: wrap(environment.time + hours, 24) }
}

export function setEnvironment(level: Level, environment: LevelEnvironment | null): Level {
  const { environment: _, ...rest } = level
  return environment ? { ...rest, environment } : rest
}
