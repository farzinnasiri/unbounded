import { forwardRef, useEffect, useMemo, useRef } from 'react'
import { Animated, Platform, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native'
import Svg, { Circle, Path, type PathProps } from 'react-native-svg'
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
  const arrow = useRef(new Animated.Value(0)).current
  const push = useRef(new Animated.Value(0)).current
  const active = useRef(new Animated.Value(0)).current
  const touched = useRef(new Animated.Value(0)).current
  const hold = useRef(new Animated.Value(0)).current
  useEffect(() => {
    let previous: typeof c.visual | undefined
    c.changed = () => {
      const v = c.visual
      const old = previous
      previous = v
      // The touch stream can run faster than rendering. Only notify
      // the parts of the pad that actually changed on this sample.
      if (old?.x !== v.x || old.y !== v.y) {
        const strength = Math.hypot(v.x, v.y)
        const mx = Math.min(1, 1 / (strength || 1)) * r * 0.646
        const destination = { x: mx * v.x, y: -mx * v.y }
        if (!v.active && old?.active && !game.options.reducedMotion) {
          Animated.spring(stick, {
            toValue: destination,
            stiffness: 610,
            damping: 32,
            mass: 0.48,
            useNativeDriver: false,
            isInteraction: false,
          }).start()
        } else stick.setValue(destination)
        arrow.setValue(strength > 0.03 ? Math.atan2(v.x, v.y) : 0)
        push.setValue(Math.min(1, strength))
      }
      if (old?.active !== v.active) active.setValue(+v.active)
      if (old?.dial !== v.dial || old.braking !== v.braking) touched.setValue(+(v.dial && !v.braking))
      if (old?.active !== v.active || old.ox !== v.ox || old.oy !== v.oy)
        anchor.setValue({ x: v.active ? v.ox - p.x : 0, y: v.active ? v.oy - p.y : 0 })
      if (old?.tune !== v.tune) dial.setValue(v.tune)
      if (old?.braking !== v.braking) hold.setValue(+v.braking)
    }
    c.resize(p)
    return () => {
      c.changed = () => {}
      c.cancel()
    }
  }, [c, game, anchor, dial, hold, stick, r, p, active, touched, arrow, push])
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
      } else {
        c.release(e.pointerId)
        if (e.type === 'pointerup') game.feedback.unlock()
      }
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
        if (e.type === 'keydown') {
          c.keys.add(e.code)
          if (!e.repeat)
            c.touch(
              e.code === 'Space' ? 'brake' : e.code === 'KeyQ' || e.code === 'KeyE' ? 'tune' : 'move',
            )
        } else c.keys.delete(e.code)
        c.changed()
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
  const knob = Math.max(43, r * 0.726)
  const tuning = game.land.world.spec.family === 'salt' ? 'EDGE' : 'WING'
  const direction = arrow.interpolate({
    inputRange: [-Math.PI, Math.PI],
    outputRange: ['-180deg', '180deg'],
  })
  return (
    <View style={StyleSheet.absoluteFill} ref={area} testID="controls" {...native}>
      <Animated.View
        pointerEvents="none"
        style={[styles.disc, size, { left: p.x - r, transform: anchor.getTranslateTransform() }]}
      >
        <Svg
          width="100%"
          height="100%"
          viewBox="0 0 128 128"
          style={StyleSheet.absoluteFill}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <Circle cx={64} cy={64} r={62.4} stroke="#143e4b" strokeOpacity={0.3} strokeWidth={2.5} />
          <Circle cx={64} cy={64} r={62.4} stroke={ivory} strokeOpacity={0.86} strokeWidth={1.4} />
          <Circle
            cx={64}
            cy={64}
            r={35}
            stroke={ivory}
            strokeOpacity={0.38}
            strokeDasharray="1 6"
            strokeWidth={1.5}
          />
          <Path
            d="M56 19 64 12 72 19 M58 25 64 20 70 25 M15 57 9 64 15 71 M113 57 119 64 113 71 M58 111 64 116 70 111"
            stroke={ivory}
            strokeWidth={2.3}
          />
        </Svg>
        <Animated.View style={[styles.grip, { opacity: active }]} />
        <Animated.View
          style={[StyleSheet.absoluteFill, { opacity: push, transform: [{ rotate: direction }] }]}
        >
          <Svg width="100%" height="100%" viewBox="0 0 128 128">
            <Path d="M56 14L64 6 72 14 67 15 67 55 61 55 61 15Z" fill={gold} />
            <Path d="M44 4Q64 -2 84 4" stroke={gold} strokeWidth={4} fill="none" strokeLinecap="round" />
          </Svg>
        </Animated.View>
        <Animated.View
          style={[
            styles.knob,
            {
              width: knob,
              height: knob,
              borderRadius: knob / 2,
              transform: [
                ...stick.getTranslateTransform(),
                { rotate: direction },
                { scale: active.interpolate({ inputRange: [0, 1], outputRange: [1, 0.92] }) },
              ],
            },
          ]}
        >
          <Svg width={24} height={24} viewBox="0 0 24 24">
            <Path d="M12 3 19 19 12 15 5 19Z" fill="#225568" fillOpacity={0.84} />
          </Svg>
        </Animated.View>
      </Animated.View>
      <View pointerEvents="none" style={[styles.disc, styles.dial, size, { left: p.ringX - r }]}>
        <Svg
          width="100%"
          height="100%"
          viewBox="0 0 128 128"
          style={StyleSheet.absoluteFill}
          fill="none"
          strokeLinecap="round"
        >
          <Circle cx={64} cy={64} r={62.4} stroke={ivory} strokeOpacity={0.73} strokeWidth={1.2} />
          <Path d={arc} stroke="#092d40" strokeWidth={6} strokeOpacity={0.43} />
          <Path d={arc} stroke={ivory} strokeWidth={2.4} strokeOpacity={0.76} />
          <ActiveArc
            d={arc}
            stroke={gold}
            strokeWidth={3.7}
            strokeDasharray={[arcLength, arcLength + 1]}
            strokeDashoffset={dial.interpolate({ inputRange: [0, 1], outputRange: [arcLength, 0] })}
          />
          <Path d={notches} stroke={ivory} strokeWidth={1.6} strokeOpacity={0.87} />
          <Path d="M29 108h8 M91 108h8 M95 104v8" stroke={ivory} strokeWidth={2} />
        </Svg>
        <Text style={styles.label}>{tuning}</Text>
        <Animated.View
          style={[
            styles.brake,
            {
              width: p.brake * 2,
              height: p.brake * 2,
              borderRadius: p.brake,
              transform: [{ scale: hold.interpolate({ inputRange: [0, 1], outputRange: [1, 0.91] }) }],
            },
          ]}
        >
          <Animated.View
            style={[StyleSheet.absoluteFill, styles.press, { opacity: hold, borderRadius: p.brake }]}
          />
          <Svg
            style={{ position: 'relative' }}
            width={24}
            height={19}
            viewBox="0 0 24 20"
            fill="none"
            stroke={ivory}
            strokeWidth={1.75}
            strokeLinecap="round"
          >
            <Path d="M5 4Q.5 10 5 16 M19 4Q23.5 10 19 16 M7.8 9 12 13 16.2 9 M12 4.5V12" />
          </Svg>
          <Text style={styles.brakeText}>BRAKE</Text>
        </Animated.View>
        <Animated.View style={[styles.grip, { opacity: hold, borderColor: '#ffd7aa' }]} />
        <Animated.View
          style={[
            styles.dot,
            {
              transform: [
                { rotate: dial.interpolate({ inputRange: [0, 1], outputRange: ['-135deg', '135deg'] }) },
                { translateY: (-r * 55) / 64 },
                { scale: touched.interpolate({ inputRange: [0, 1], outputRange: [1, 1.3] }) },
              ],
            },
          ]}
        >
          <View style={{ width: 6, height: 6, borderRadius: 4, backgroundColor: '#ae682c' }} />
        </Animated.View>
      </View>
    </View>
  )
}

const ivory = '#fffcf1',
  gold = '#ffdc94'
const arc = 'M25.109 102.891A55 55 0 1 1 102.891 102.891'
const arcLength = 2 * 55 * sweep
const notches = Array.from({ length: 13 }, (_, i) => {
  const a = ((i - 6) * sweep) / 6
  const p = (d: number) => (64 + Math.sin(a) * d).toFixed(2) + ' ' + (64 - Math.cos(a) * d).toFixed(2)
  return 'M' + p(47) + 'L' + p(i % 2 ? 44.7 : 41)
}).join(' ')
// Animated injects a native layout prop that is invalid on a DOM path.
const Arc = forwardRef<Path, PathProps & { collapsable?: boolean }>(
  ({ collapsable: _, ...props }, ref) => <Path {...props} ref={ref} />,
)
const ActiveArc = Animated.createAnimatedComponent(Arc)
const styles = StyleSheet.create({
  disc: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(12,48,68,.33)',
  },
  grip: { position: 'absolute', inset: -3, borderRadius: 100, borderWidth: 3, borderColor: '#fffce8' },
  knob: {
    backgroundColor: 'rgba(255,255,247,.93)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.75,
    borderColor: '#ffffff',
    boxShadow: '0px 2px 6px #143b4470',
  },
  dial: { backgroundColor: 'rgba(11,49,66,.42)' },
  brake: {
    alignItems: 'center',
    justifyContent: 'center',
    borderColor: '#fffce6be',
    borderWidth: 1.2,
    backgroundColor: 'rgba(5,36,52,.51)',
  },
  press: { backgroundColor: '#b3422a' },
  label: {
    position: 'absolute',
    bottom: '10.5%',
    color: ivory,
    fontWeight: '800',
    fontSize: 10,
    letterSpacing: 1.2,
    textShadowColor: '#102f39',
    textShadowRadius: 3,
  },
  brakeText: { color: ivory, fontSize: 8.5, fontWeight: '800', letterSpacing: 0.45, marginTop: 1 },
  dot: {
    width: 18,
    height: 18,
    borderRadius: 10,
    borderWidth: 1.65,
    borderColor: '#875d38',
    backgroundColor: gold,
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0px 1px 5px #143b445c',
  },
})
