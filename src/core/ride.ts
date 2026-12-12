import type { Family } from './config'
import type { Input } from './sim'

// Each half second has a constant thumb position. Share the gesture with
// the browser harness so a phone can reproduce it without a debugger.
export const testSeconds = 30
export function rideInput(family: Family, i: number): Input {
  const wind = family === 'wind'
  return {
    steer: i < 3 ? 0 : Math.sin((i - 3) * 0.52) * (wind ? 0.39 : 0.49),
    drive: wind ? (i < 5 ? 1 : i % 22 > 17 ? -0.43 : i % 22 > 13 ? 0.86 : 0.028) : i % 14 < 10 ? 1 : 0,
    tune: wind ? 0.85 : 0.58,
    brake: false,
  }
}
