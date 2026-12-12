import { useEffect, useMemo, useRef } from 'react'
import { Animated, Platform, StyleSheet, View, type GestureResponderEvent } from 'react-native'
import { pads, sweep } from '../core/controls'
import type { Game } from '../runtime/game'

type Props = {
  game: Game
  width: number
  height: number
  bottom: number
  onLab: () => void
  onWorld: () => void
}
const keys = new Set([
  'KeyW',
  'KeyS',
  'KeyA',
  'KeyD',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Space',
  'KeyQ',
  'KeyE',
])
export function Pad({ game, width, height, bottom, onLab, onWorld }: Props) {
  const area = useRef<React.ComponentRef<typeof View>>(null)
  const { controls: c } = game
  const p = useMemo(() => pads(width, height, bottom), [width, height, bottom])
  const r = p.radius
  const stick = useRef(new Animated.ValueXY()).current
  const anchor = useRef(new Animated.ValueXY()).current
  const dial = useRef(new Animated.Value(c.input.tune)).current
  const hold = useRef(new Animated.Value(0)).current
  useEffect(() => {
    c.changed = () => {
      const v = c.visual
      stick.setValue({ x: r * 0.66 * v.x, y: -r * 0.66 * v.y })
      anchor.setValue({ x: v.active ? v.ox - p.x : 0, y: v.active ? v.oy - p.y : 0 })
      dial.setValue(v.tune)
      hold.setValue(+v.braking)
    }
    c.resize(p)
    return () => {
      c.changed = () => {}
      c.cancel()
    }
  }, [c, anchor, dial, hold, stick, r, p])
  useEffect(() => {
    if (Platform.OS !== 'web' || !area.current) return
    const el = area.current as unknown as HTMLDivElement
    el.style.touchAction = 'none'
    el.style.userSelect = 'none'
    const handle = (e: PointerEvent) => {
      e.preventDefault()
      const box = el.getBoundingClientRect()
      const x = e.clientX - box.left,
        y = e.clientY - box.top
      if (e.type === 'pointerdown') {
        el.setPointerCapture(e.pointerId)
        c.down(e.pointerId, x, y)
      } else if (e.type === 'pointermove') {
        if (el.hasPointerCapture(e.pointerId)) c.drag(e.pointerId, x, y)
      } else c.release(e.pointerId)
    }
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      c.wheel(-e.deltaY * 0.0015)
    }
    const key = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      )
        return
      if (keys.has(e.code)) {
        e.preventDefault()
        if (e.type === 'keydown') c.keys.add(e.code)
        else c.keys.delete(e.code)
      } else if (!e.repeat && e.type === 'keydown') {
        if (e.code === 'KeyR') game.restart()
        if (e.code === 'KeyM') onWorld()
        if (e.code === 'Backquote' || e.code === 'KeyL') onLab()
      }
    }
    const stop = () => c.cancel()
    const events = [
      'pointerdown',
      'pointermove',
      'pointercancel',
      'pointerup',
      'lostpointercapture',
    ] as const
    for (const name of events) el.addEventListener(name, handle)
    el.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', key)
    window.addEventListener('blur', stop)
    return () => {
      for (const name of events) el.removeEventListener(name, handle)
      el.removeEventListener('wheel', wheel)
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', key)
      window.removeEventListener('blur', stop)
    }
  }, [c, game, onLab, onWorld])
  const touch = (action: 'down' | 'drag' | 'release') => (e: GestureResponderEvent) => {
    for (const t of e.nativeEvent.changedTouches) c[action](Number(t.identifier), t.pageX, t.pageY)
  }
  const native =
    Platform.OS === 'web'
      ? {}
      : {
          onTouchStart: touch('down'),
          onTouchMove: touch('drag'),
          onTouchEnd: touch('release'),
          onTouchCancel: touch('release'),
        }
  const size = { top: p.y - r, width: 2 * r, height: 2 * r, borderRadius: r }
  return (
    <View style={StyleSheet.absoluteFill} ref={area} testID="controls" {...native}>
      <Animated.View
        pointerEvents="none"
        style={[styles.disc, size, { left: p.x - r, transform: anchor.getTranslateTransform() }]}
      >
        <View style={[styles.inner, { borderRadius: r }]} />
        <Animated.View
          style={[
            styles.knob,
            {
              width: 0.65 * r,
              height: 0.65 * r,
              borderRadius: r,
              transform: stick.getTranslateTransform(),
            },
          ]}
        />
      </Animated.View>
      <View pointerEvents="none" style={[styles.ring, size, { left: p.ringX - r }]}>
        <View style={[styles.inner, { borderRadius: r }]} />
        {Array.from({ length: 13 }, (_, i) => (
          <View
            key={i}
            style={[
              styles.tick,
              {
                height: i % 3 === 0 ? 8 : 3,
                transform: [{ rotate: (i / 6 - 1) * sweep + 'rad' }, { translateY: -r + 5 }],
              },
            ]}
          />
        ))}
        <View style={styles.brake}>
          <Animated.View style={[styles.press, { opacity: hold }]} />
        </View>
        <Animated.View
          style={[
            styles.dot,
            {
              transform: [
                { rotate: dial.interpolate({ inputRange: [0, 1], outputRange: ['-135deg', '135deg'] }) },
                { translateY: -r },
              ],
            },
          ]}
        />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  disc: {
    position: 'absolute',
    backgroundColor: 'rgba(22,59,80,.15)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    backgroundColor: 'rgba(24,62,69,.13)',
    borderWidth: 1.55,
    borderColor: 'rgba(255,252,226,.94)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tick: { position: 'absolute', backgroundColor: '#fffbdf', width: 1.3, opacity: 0.84 },
  inner: {
    position: 'absolute',
    top: 3,
    left: 3,
    right: 3,
    bottom: 3,
    borderWidth: 0.8,
    borderColor: 'rgba(255,255,255,.42)',
  },
  dot: {
    width: 13,
    height: 13,
    borderRadius: 8,
    borderWidth: 1.2,
    borderColor: '#9b7846',
    backgroundColor: '#ffefbf',
    position: 'absolute',
  },
  knob: {
    backgroundColor: 'rgba(255,255,246,.85)',
    borderWidth: 1,
    borderColor: '#ffffff9a',
    boxShadow: '0px 2px 6px #143b4433',
  },
  brake: {
    width: 22,
    height: 22,
    borderRadius: 12,
    borderColor: '#fff9dca0',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  press: { width: 14, height: 14, borderRadius: 7, backgroundColor: '#ffead2' },
})
