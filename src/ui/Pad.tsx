import { forwardRef, useEffect, useMemo, useRef, useState } from 'react'
import { Animated, Platform, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native'
import Svg, { Circle, Path } from 'react-native-svg'
import { pads, type Medium } from '../core/controls'
import type { Game } from '../runtime/game'

type Props = {
  game: Game
  width: number
  height: number
  bottom: number
  onLab: () => void
  onWorld: () => void
  onCross: () => void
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
  'ShiftLeft',
  'ShiftRight',
  'KeyB',
  'KeyF',
  'KeyQ',
  'KeyE',
])
export function Pad({ game, width, height, bottom, onLab, onWorld, onCross }: Props) {
  const crossing = useRef(onCross)
  crossing.current = onCross
  const area = useRef<React.ComponentRef<typeof View>>(null)
  const { controls: c } = game
  const p = useMemo(() => pads(width, height, bottom), [width, height, bottom])
  const r = p.radius
  const stick = useRef(new Animated.ValueXY()).current
  const anchor = useRef(new Animated.ValueXY()).current
  const trim = useRef(new Animated.Value(c.input.tune)).current
  const arrow = useRef(new Animated.Value(0)).current
  const push = useRef(new Animated.Value(0)).current
  const active = useRef(new Animated.Value(0)).current
  const touched = useRef(new Animated.Value(0)).current
  const burst = useRef(new Animated.Value(0)).current
  const charge = useRef(new Animated.Value(game.sim.p.reserve)).current
  const leap = useRef(new Animated.Value(0)).current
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
      if (old?.tuning !== v.tuning) touched.setValue(+v.tuning)
      if (old?.bursting !== v.bursting) burst.setValue(+v.bursting)
      if (old?.jumping !== v.jumping) leap.setValue(+v.jumping)
      if (old?.active !== v.active || old.ox !== v.ox || old.oy !== v.oy)
        anchor.setValue({ x: v.active ? v.ox - p.x : 0, y: v.active ? v.oy - p.y : 0 })
      if (old?.tune !== v.tune) trim.setValue(v.tune)
      if (old?.braking !== v.braking) hold.setValue(+v.braking)
    }
    c.resize(p)
    return () => {
      c.changed = () => {}
      c.cancel()
    }
  }, [c, game, anchor, trim, burst, leap, hold, stick, r, p, active, touched, arrow, push])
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
        c.release(e.pointerId, e.type === 'pointerup')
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
        c.key(e.code, e.type === 'keydown')
      } else if (!e.repeat && e.type === 'keydown') {
        if (e.code === 'KeyR') game.restart()
        if (e.code === 'KeyM') onWorld()
        if (e.code === 'KeyN') crossing.current()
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
  const touch = (action: 'down' | 'drag' | 'release' | 'cancel') => (e: GestureResponderEvent) => {
    for (const t of e.nativeEvent.changedTouches) {
      const id = Number(t.identifier)
      if (action === 'down' || action === 'drag') c[action](id, t.pageX, t.pageY)
      else c.release(id, action === 'release')
    }
  }
  const native =
    Platform.OS === 'web'
      ? {}
      : {
          onTouchStart: touch('down'),
          onTouchMove: touch('drag'),
          onTouchEnd: touch('release'),
          onTouchCancel: touch('cancel'),
        }
  const size = { top: p.y - r, width: 2 * r, height: 2 * r, borderRadius: r }
  const knob = Math.max(43, r * 0.726)
  const [gate, setGate] = useState(!!game.approach)
  const [medium, setMedium] = useState(game.medium)
  const [vault, setVault] = useState(game.sim.vaultReady)
  const wing = medium === 'air' || game.land.world.wing > 0.5
  const water = medium === 'skim' || medium === 'swim'
  useEffect(() => {
    charge.setValue(game.sim.p.reserve)
    game.onReserve = (v) => charge.setValue(v)
    game.onApproach = setGate
    setGate(!!game.approach)
    game.onMedium = (medium, vault) => {
      setMedium(medium)
      setVault(vault)
    }
    game.onMedium(game.medium, game.sim.vaultReady)
    return () => {
      game.onReserve = undefined
      game.onApproach = undefined
      game.onMedium = undefined
    }
  }, [game, charge])
  const slideY = trim.interpolate({ inputRange: [0, 1], outputRange: [p.rail / 2, -p.rail / 2] })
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
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <View
          style={[
            styles.track,
            { left: p.slider - 24, top: p.center - p.rail / 2 - 34, height: p.rail + 68 },
          ]}
        >
          <Text style={styles.label}>
            {water ? (medium === 'skim' ? 'SKIM' : 'RISE') : wing ? 'OPEN' : 'GRIP'}
          </Text>
          <View style={[styles.line, { height: p.rail }]} />
          <View style={[styles.fill, { height: p.rail }]}>
            <Animated.View
              style={[
                styles.bar,
                {
                  transform: [
                    { translateY: trim.interpolate({ inputRange: [0, 1], outputRange: [p.rail, 0] }) },
                  ],
                },
              ]}
            />
          </View>
          {Array.from({ length: 7 }, (_, i) => (
            <View
              key={i}
              style={{
                position: 'absolute',
                top: 32.5 + (i * p.rail) / 6,
                width: i % 3 === 0 ? 28 : 17,
                height: i % 3 === 0 ? 1.4 : 1,
                backgroundColor: ivory,
                opacity: i % 3 === 0 ? 0.83 : 0.45,
              }}
            />
          ))}
          <Animated.View
            testID="tune-handle"
            style={[
              styles.thumb,
              {
                // Share the track origin. A percentage inside the padded track
                // placed the handle nine points too high on iOS.
                top: 33 + p.rail / 2 - 13,
                transform: [
                  { translateY: slideY },
                  { scale: touched.interpolate({ inputRange: [0, 1], outputRange: [1, 1.13] }) },
                ],
              },
            ]}
          >
            <Svg
              width={25}
              height={22}
              viewBox="0 0 25 22"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              stroke="#5d3925"
            >
              <Path d="M7 7 12.5 3.5 18 7 M7 15 12.5 18.5 18 15" />
              <Path d="M3 11H22" strokeWidth={1.5} />
            </Svg>
          </Animated.View>
          <Text style={styles.label}>{water ? 'DIVE' : wing ? 'TUCK' : 'DRIFT'}</Text>
        </View>
        <Action x={p.action} y={p.burst} radius={p.button} pressed={burst} charge={charge} gate={gate} />
        <Action
          x={p.action}
          y={p.jump}
          radius={p.button}
          pressed={leap}
          jump
          vault={vault}
          medium={medium}
        />
        <Action x={p.action} y={p.brake} radius={p.button - 2} pressed={hold} medium={medium} />
        <Animated.View
          style={{
            position: 'absolute',
            left: p.action - 10,
            top: (p.jump + p.burst) / 2 - 6,
            opacity: leap,
          }}
        >
          <Svg
            width={20}
            height={12}
            viewBox="0 0 20 12"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <Path d="M4 9 10 4 16 9" stroke="#432515" strokeWidth={4.5} />
            <Path d="M4 9 10 4 16 9" stroke={gold} strokeWidth={2.6} />
          </Svg>
        </Animated.View>
      </View>
    </View>
  )
}

const ivory = '#fffcf1',
  gold = '#ffdc94'

// Animated injects a native layout flag that has no SVG equivalent on web.
const Gauge = Animated.createAnimatedComponent(
  forwardRef<Circle, React.ComponentProps<typeof Circle> & { collapsable?: boolean }>(
    ({ collapsable: _layout, ...props }, ref) => <Circle ref={ref} {...props} />,
  ),
)

const jumps: Record<Medium, string> = { foot: 'JUMP', swim: 'KICK', skim: 'POP', air: 'CATCH' }

function Action({
  x,
  y,
  radius,
  pressed,
  charge,
  gate,
  jump,
  vault,
  medium = 'foot',
}: {
  x: number
  y: number
  radius: number
  pressed: Animated.Value
  charge?: Animated.Value
  gate?: boolean
  jump?: boolean
  vault?: boolean
  medium?: Medium
}) {
  return (
    <Animated.View
      style={[
        styles.disc,
        styles.action,
        {
          left: x - radius,
          top: y - radius,
          width: radius * 2,
          height: radius * 2,
          borderRadius: radius,
          ...(vault && { backgroundColor: '#843813c9', borderWidth: 2, borderColor: gold }),
          transform: [{ scale: pressed.interpolate({ inputRange: [0, 1], outputRange: [1, 0.895] }) }],
        },
      ]}
    >
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            borderRadius: radius,
            opacity: pressed,
            backgroundColor: charge ? '#a64c14' : jump ? '#a53b20' : '#8c3431',
          },
        ]}
      />
      {charge && (
        <Svg
          style={[StyleSheet.absoluteFill, { transform: [{ rotate: '-90deg' }] }]}
          width={2 * radius}
          height={2 * radius}
          viewBox="0 0 72 72"
        >
          <Circle
            cx={36}
            cy={36}
            r={33}
            fill="none"
            stroke="#512e1a"
            strokeOpacity={0.37}
            strokeWidth={4}
          />
          <Gauge
            testID="surge-gauge"
            cx={36}
            cy={36}
            r={33}
            fill="none"
            stroke="#ffdb83"
            strokeWidth={4}
            strokeDasharray={[66 * Math.PI, 66 * Math.PI]}
            strokeDashoffset={charge.interpolate({ inputRange: [0, 1], outputRange: [66 * Math.PI, 0] })}
          />
        </Svg>
      )}
      <Animated.View style={[styles.grip, { opacity: pressed, borderColor: gold, inset: -6 }]} />
      <View>
        <Svg
          width={29}
          height={22}
          viewBox="0 0 30 23"
          fill="none"
          stroke={charge || jump ? gold : ivory}
          strokeWidth={2.25}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {gate ? (
            <Path
              d="M16 21C9 21 5 17 5 11S9 1 15 1 25 6 25 11Q25 16 21 19M11 11H28M22 6L28 11 22 16"
              stroke={gold}
            />
          ) : charge ? (
            <Path d="M17 1 6 13H14L12 22 25 9H16L17 1Z" strokeWidth={1.6} fill={gold} />
          ) : vault ? (
            <Path d="M3 19Q7 4 25 4 M20 1L26 4L21 9 M12 21H16V14H28" />
          ) : jump && medium === 'air' ? (
            <Path
              d="M14 16C8 16 5 10 2 4Q9 5 15 10Q21 5 28 4C25 10 22 16 16 16L15 21Z"
              strokeWidth={1.85}
            />
          ) : jump && (medium === 'swim' || medium === 'skim') ? (
            <Path d="M9 10 15 3 21 10 M15 4V14 M2 18Q6 21 10 18T19 18T28 18" />
          ) : jump ? (
            <Path d="M3 13Q11 9 15 3Q19 9 27 13 M8 18L15 12L22 18 M15 12V21" />
          ) : medium === 'air' ? (
            <Path d="M3 17Q4 6 15 5Q26 6 27 17Q22 12 15 13Q8 12 3 17 M11 17 15 21 19 17" />
          ) : (
            <Path d="M5 4Q0 11 5 18 M25 4Q30 11 25 18 M11 16V6 M19 16V6" strokeWidth={2.8} />
          )}
        </Svg>
      </View>
      <Text style={styles.label} maxFontSizeMultiplier={1.08}>
        {gate
          ? 'CROSS'
          : charge
            ? 'SURGE'
            : vault
              ? 'VAULT'
              : jump
                ? jumps[medium]
                : medium === 'air'
                  ? 'FLARE'
                  : 'BRAKE'}
      </Text>
    </Animated.View>
  )
}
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
  track: {
    position: 'absolute',
    width: 48,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: '#fffce6a0',
    backgroundColor: 'rgba(12,40,58,.51)',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  action: { borderWidth: 1.45, borderColor: '#fffce6da', backgroundColor: 'rgba(12,40,58,.52)', gap: 2 },
  label: {
    color: ivory,
    fontWeight: '800',
    fontSize: 10,
    lineHeight: 12,
    letterSpacing: 0.35,
    textShadowRadius: 3,
    textShadowColor: '#102f39',
  },
  line: { position: 'absolute', width: 4, borderRadius: 3, top: 33, backgroundColor: '#072f41a0' },
  fill: { position: 'absolute', width: 3, borderRadius: 3, top: 33, overflow: 'hidden' },
  bar: { width: 3, height: '100%', backgroundColor: gold },
  thumb: {
    position: 'absolute',
    width: 40,
    height: 26,
    borderRadius: 13,
    backgroundColor: gold,
    borderColor: ivory,
    borderWidth: 1.3,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0px 2px 6px #143b4490',
  },
})
