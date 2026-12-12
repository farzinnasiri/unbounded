import { useRef } from 'react'
import { Platform, Pressable, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native'
import { clamp } from '../core/math'

export const color = {
  ink: '#082534',
  ivory: '#fff9e9',
  muted: '#b2cbcd',
  mint: '#a5eed3',
  brass: '#f5d399',
  coral: '#ffac90',
  line: '#d2ede528',
  well: '#041b2699',
}

export const shared = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  label: { color: color.ivory, fontSize: 14, fontWeight: '500' },
  note: { color: color.muted, fontSize: 12, lineHeight: 18 },
  number: { color: color.mint, fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  mono: { fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }) },
  dim: { opacity: 0.46 },
})

export function Section({ children }: { children: string }) {
  return (
    <View style={[shared.row, styles.section]}>
      <Text accessibilityRole="header" style={styles.heading}>
        {children}
      </Text>
      <View style={styles.line} />
    </View>
  )
}

type ButtonProps = {
  title: string
  label?: string
  onPress: () => void
  disabled?: boolean
  primary?: boolean
}
export function Button({ title, label, onPress, disabled, primary }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary && styles.primary,
        (disabled || pressed) && shared.dim,
      ]}
    >
      <Text style={[styles.action, primary && { color: color.ink }]}>{title}</Text>
    </Pressable>
  )
}

export function Choice<K extends string>({
  items,
  value,
  onChange,
}: {
  items: Record<K, string>
  value: K
  onChange: (key: K) => void
}) {
  return (
    <View style={styles.choice}>
      {(Object.keys(items) as K[]).map((key) => {
        const active = key === value
        return (
          <Pressable
            key={key}
            accessibilityRole="radio"
            aria-checked={active}
            accessibilityLabel={items[key]}
            onPress={() => {
              if (!active) onChange(key)
            }}
            style={({ pressed }) => [styles.segment, active && styles.selected, pressed && shared.dim]}
          >
            <Text style={[styles.action, { color: active ? color.mint : color.muted }]}>
              {items[key]}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

export function Toggle({
  label,
  value,
  onChange,
}: {
  label: string
  value: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      aria-checked={value}
      accessibilityLabel={label}
      onPress={() => onChange(!value)}
      style={({ pressed }) => [shared.row, styles.toggle, pressed && shared.dim]}
    >
      <Text style={shared.label}>{label}</Text>
      <View style={[styles.switchTrack, value && styles.on]}>
        <View style={[styles.switchThumb, value && { backgroundColor: color.ink }]} />
      </View>
    </Pressable>
  )
}

export type Scale = readonly [label: string, step: number, unit?: string]
type SliderProps = {
  scale: Scale
  range: readonly [number, number]
  value: number
  onChange: (value: number) => void
}
const inset = 12
export function Slider({
  scale: [label, step, unit = ''],
  range: [min, max],
  value,
  onChange,
}: SliderProps) {
  const width = useRef(0)
  const drag = useRef({ x: 0, y: 0, axis: '' })
  const percent = `${100 * clamp((value - min) / (max - min))}%` as const
  const display =
    unit === 'clock'
      ? [Math.floor(Math.round(value * 60) / 60), Math.round(value * 60) % 60]
          .map((n) => String(n).padStart(2, '0'))
          .join(':')
      : `${value}${unit}`
  function change(n: number) {
    const next = clamp(Number(n.toFixed(5)), min, max)
    if (Number.isFinite(next) && next !== value) onChange(next)
  }
  function seek({ nativeEvent: e }: GestureResponderEvent) {
    if (width.current <= 2 * inset) return
    const t = clamp((e.locationX - inset) / (width.current - 2 * inset))
    change(min + Math.round((t * (max - min)) / step) * step)
  }
  function move(e: GestureResponderEvent) {
    const start = drag.current
    if (!start.axis) {
      const dx = Math.abs(e.nativeEvent.pageX - start.x),
        dy = Math.abs(e.nativeEvent.pageY - start.y)
      if (Math.max(dx, dy) < 5) return
      start.axis = dx > dy ? 'x' : 'y'
    }
    if (start.axis === 'x') seek(e)
  }
  function nudge(direction: number) {
    const up = direction > 0
    const disabled = up ? value >= max : value <= min
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={(up ? 'Increase ' : 'Decrease ') + label}
        onPress={() => change(value + direction * step)}
        disabled={disabled}
        style={({ pressed }) => [styles.step, (pressed || disabled) && shared.dim]}
      >
        <Text style={styles.symbol}>{up ? '+' : '−'}</Text>
      </Pressable>
    )
  }
  return (
    <View style={styles.slider}>
      <View style={shared.row}>
        <Text style={shared.label}>{label}</Text>
        <Text style={shared.number}>{display}</Text>
      </View>
      <View style={shared.row}>
        {nudge(-1)}
        <View
          style={styles.touch}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={label}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-valuetext={display}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) =>
            change(value + (e.nativeEvent.actionName === 'increment' ? step : -step))
          }
          tabIndex={0}
          onKeyDown={(e) => {
            const key = e.nativeEvent.key
            if (key === 'ArrowRight' || key === 'ArrowUp') change(value + step)
            else if (key === 'ArrowLeft' || key === 'ArrowDown') change(value - step)
            else if (key === 'Home') change(min)
            else if (key === 'End') change(max)
            else return
            e.preventDefault()
          }}
          onLayout={(e) => {
            width.current = e.nativeEvent.layout.width
          }}
          onStartShouldSetResponder={() => true}
          onResponderGrant={(e) => {
            drag.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, axis: '' }
          }}
          onResponderMove={move}
          onResponderRelease={(e) => {
            if (drag.current.axis !== 'y') seek(e)
          }}
          onResponderTerminationRequest={() => drag.current.axis !== 'x'}
        >
          <View pointerEvents="none" style={styles.track}>
            <View style={[styles.fill, { width: percent }]} />
            <View style={[styles.thumb, { left: percent }]} />
          </View>
        </View>
        {nudge(1)}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  section: { marginTop: 16, marginBottom: 10, gap: 12 },
  heading: {
    color: color.brass,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.75,
    textTransform: 'uppercase',
  },
  line: { flex: 1, height: 1, backgroundColor: color.line },
  button: {
    minHeight: 42,
    paddingHorizontal: 13,
    borderRadius: 13,
    borderColor: color.line,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#dbf7eb0a',
  },
  primary: { backgroundColor: color.mint, borderColor: color.mint, flex: 1 },
  action: { fontSize: 13, fontWeight: '600', color: color.ivory, textAlign: 'center' },
  choice: { flexDirection: 'row', borderRadius: 15, padding: 3, backgroundColor: color.well },
  segment: { flex: 1, minHeight: 40, justifyContent: 'center', alignItems: 'center', borderRadius: 12 },
  selected: { backgroundColor: '#a5eed31f', borderWidth: 1, borderColor: '#a5eed33d' },
  toggle: { minHeight: 50 },
  switchTrack: { width: 42, height: 25, padding: 3, borderRadius: 20, backgroundColor: '#44606b' },
  on: { alignItems: 'flex-end', backgroundColor: color.mint },
  switchThumb: { width: 19, height: 19, borderRadius: 10, backgroundColor: color.ivory },
  slider: { paddingTop: 6 },
  step: { width: 42, height: 44, alignItems: 'center', justifyContent: 'center' },
  symbol: {
    color: color.ivory,
    backgroundColor: '#b9e8e917',
    fontSize: 20,
    textAlign: 'center',
    lineHeight: 28,
    width: 30,
    height: 30,
    borderRadius: 15,
    overflow: 'hidden',
  },
  touch: {
    flex: 1,
    height: 44,
    justifyContent: 'center',
    paddingHorizontal: inset,
    ...(Platform.OS === 'web'
      ? ({ touchAction: 'pan-y', cursor: 'pointer', userSelect: 'none' } as const)
      : {}),
  },
  track: { height: 4, borderRadius: 2, backgroundColor: '#43636d' },
  fill: { height: 4, borderRadius: 2, backgroundColor: color.mint },
  thumb: {
    position: 'absolute',
    top: -7,
    marginLeft: -9,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: color.ivory,
    borderColor: '#254c53',
    borderWidth: 1,
  },
})
