import { useEffect, useRef, useState, useCallback } from 'react'
import {
  Animated,
  AppState,
  Easing,
  PixelRatio,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Canvas, type CanvasRef } from 'react-native-webgpu'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import { useKeepAwake } from 'expo-keep-awake'
import { defaults, type Signature } from './src/core/config'
import { nextWorld } from './src/core/crossing'
import { chart } from './src/ui/Destinations'
import { chartTitle, synthesize } from './src/core/atlas'
import {
  arrival,
  readJournal,
  currentSpot,
  storageKey,
  currentPage,
  pageFor,
  remember,
} from './src/core/journal'
import { Game } from './src/runtime/game'
import { Pad } from './src/ui/Pad'
import { Lab, type Hud } from './src/ui/Lab'
import { Sign, Wayfinder } from './src/ui/Wayfinder'
import { Telemetry, TrialHud } from './src/ui/Telemetry'

// The last drawable stays on screen while the next pipeline compiles.
// A slow Metal warm-up should still feel like travelling through the ring.
// Animate on the native UI thread and never steal a held thumb from Pad.
function Passage({ reduced }: { reduced: boolean }) {
  const pulse = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (reduced) return
    const wave = Animated.loop(
      Animated.timing(pulse, {
        toValue: 1,
        easing: Easing.linear,
        duration: 1650,
        useNativeDriver: Platform.OS !== 'web',
      }),
    )
    wave.start()
    return () => wave.stop()
  }, [pulse, reduced])
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="passage">
      {[0, 0.21].map((delay) => {
        if (reduced && delay) return null
        const range = [delay, delay + 0.18, delay + 0.78]
        const opacity = reduced
          ? 0.68
          : pulse.interpolate({
              inputRange: range,
              outputRange: [0, delay ? 0.65 : 0.9, 0],
              extrapolate: 'clamp',
            })
        const scale = reduced
          ? 1
          : pulse.interpolate({
              inputRange: range,
              outputRange: [0.58, 1.14, 3.9],
              extrapolate: 'clamp',
            })
        return <Animated.View key={delay} style={[styles.ripple, { opacity, transform: [{ scale }] }]} />
      })}
    </View>
  )
}

function Play({ retry }: { retry: () => void }) {
  useKeepAwake()
  const ref = useRef<CanvasRef>(null)
  const alive = useRef<Game | null>(null)
  const journal = useRef(readJournal(null))
  const [game, setGame] = useState<Game | null>(null)
  const [spec, setWorld] = useState(defaults.salt)
  const [error, setError] = useState('')
  const [menu, setMenu] = useState<'world' | 'lab' | 'test' | 'report' | null>(null)
  const [hud, setHud] = useState<Hud>('fps')
  const keepPad = useRef(false)
  const [busy, setBusy] = useState(true)
  const [waiting, setWaiting] = useState(false)
  useEffect(() => {
    // Leave the previous frame visible during a quick world switch.
    if (!game || !busy) {
      setWaiting(false)
      return
    }
    const delay = setTimeout(() => setWaiting(true), 480)
    return () => clearTimeout(delay)
  }, [game, busy])
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const openLab = useCallback(() => setMenu('lab'), [])
  const openWorld = useCallback(() => setMenu('world'), [])
  const close = useCallback(() => setMenu(null), [])
  const save = useCallback(() => {
    const session = alive.current
    if (!session?.sim || !session.land || session.trial) return
    const book = journal.current,
      world = session.land.world.spec
    remember(book, world, currentSpot(session.sim))
    book.options = { ...session.options }
    void AsyncStorage.setItem(storageKey, JSON.stringify(book)).catch(() => {})
  }, [])
  useEffect(() => {
    if (!game) return
    if (menu !== 'test' && menu !== 'report') game.returnFromTrial()
    game.setMenu(menu !== null && menu !== 'test')
    save()
    if (!menu || Platform.OS !== 'web') return
    const escape = (e: KeyboardEvent) => {
      if (e.code === 'Escape') setMenu(null)
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [game, menu, save])
  useEffect(() => {
    let off: undefined | (() => void)
    let gone = false
    const boot = async () => {
      try {
        const book = (journal.current = readJournal(
          await AsyncStorage.getItem(storageKey).catch(() => null),
        ))
        if (gone) return
        setHud(book.hud)
        const ctx = ref.current?.getContext('webgpu')
        if (!ctx)
          throw Error('WebGPU is unavailable. Try current Safari or Chrome on HTTPS or localhost.')
        const session = (alive.current = new Game(ctx))
        session.onError = setError
        session.onWorld = (s) => {
          if (!gone) {
            setWorld(s)
            save()
          }
        }
        Object.assign(session.options, book.options)
        session.resize(width, height, PixelRatio.get())
        const address = Platform.OS === 'web' ? new URL(window.location.href) : null
        const world = address?.searchParams.get('world') ?? null
        const choice = address?.searchParams.get('traveler') ?? null
        const { page, traveler } = arrival(book, world, choice)
        session.options.traveler = traveler
        await session.start(page.world, page.last)
        if (gone) return
        if (address && (world !== null || choice !== null)) {
          // Consume launch choices once. Refresh and offline reload should
          // resume wherever the player went after opening the link.
          address.searchParams.delete('world')
          address.searchParams.delete('traveler')
          window.history.replaceState(window.history.state, '', address.href)
        }
        if (__DEV__) {
          const { attachProbe } = require('./src/runtime/probe') as typeof import('./src/runtime/probe')
          off = attachProbe(session)
        }
        setGame(session)
        setBusy(false)
      } catch (e) {
        if (!gone) {
          console.error(e)
          setError(String(e))
        }
      }
    }
    const raf = requestAnimationFrame(() => void boot())
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') save()
      alive.current?.setBackground(state !== 'active')
    })
    if (Platform.OS === 'web') window.addEventListener('pagehide', save)
    const timer = setInterval(save, 12000)
    return () => {
      gone = true
      cancelAnimationFrame(raf)
      clearInterval(timer)
      if (Platform.OS === 'web') window.removeEventListener('pagehide', save)
      off?.()
      sub.remove()
      alive.current?.dispose()
      alive.current = null
    }
  }, [save])
  useEffect(() => {
    alive.current?.resize(width, height, PixelRatio.get())
  }, [width, height])
  async function load(s: Signature, crossing = false) {
    if (!game || busy) return
    save()
    const old = pageFor(journal.current, s)
    const spot = s.seed === old?.world.seed ? old.last : undefined
    keepPad.current = crossing && menu === null
    setBusy(true)
    setMenu(null)
    try {
      if (crossing) game.feedback.unlock()
      await game.load(s, spot, crossing)
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }
  const book = journal.current
  const visit = (target: Signature) => {
    if ((target.atlas ?? target.family) === book.current) close()
    else void load(pageFor(book, target)?.world ?? target, true)
  }
  useEffect(() => {
    if (!game || busy || menu) return
    game.onThread = (code) => visit(synthesize(code))
    return () => {
      game.onThread = undefined
    }
  }, [game, busy, menu, visit])
  const cross = () => {
    if (!game || busy || game.land.crossing) return
    visit(nextWorld(book, chart, Math.floor(Math.random() * 4294967296)))
  }
  return (
    <View style={styles.all}>
      <StatusBar hidden />
      <Canvas
        ref={ref}
        style={StyleSheet.absoluteFill}
        android={{ backingView: 'SurfaceView', opaque: true }}
      />
      {game && !menu && (!busy || keepPad.current) && !error && (
        <>
          <Pad
            width={width}
            height={height}
            bottom={insets.bottom}
            game={game}
            onLab={openLab}
            onWorld={openWorld}
            onCross={cross}
          />
          <View pointerEvents="box-none" style={[styles.bar, { top: Math.max(insets.top + 7, 18) }]}>
            <Pressable
              onPress={openWorld}
              onLongPress={cross}
              delayLongPress={620}
              hitSlop={9}
              accessibilityHint="Hold to cross into a new world"
              style={({ pressed }) => [styles.chip, pressed && styles.cross]}
              accessibilityRole="button"
              accessibilityLabel="Worlds"
            >
              <Sign family={spec.family} size={19} />
              <Text style={styles.title}>{chartTitle(spec)}</Text>
            </Pressable>
            <Telemetry game={game} hud={hud} open={openLab} />
          </View>
        </>
      )}
      {menu === 'world' && game && (
        <Wayfinder
          journal={book}
          onWorld={visit}
          onTraveler={(choice) => {
            game.options.traveler = choice
            close()
          }}
          close={close}
          lab={openLab}
          onMark={() => {
            currentPage(book).mark = currentSpot(game.sim)
            close()
          }}
          onReturn={() => {
            const s = currentPage(book).mark
            if (s) game.returnTo(s)
            close()
          }}
          restart={() => {
            game.restart()
            close()
          }}
          randomize={() => void load({ ...spec, seed: Math.floor(Math.random() * 4294967296) })}
        />
      )}
      {menu === 'test' && game && (
        <View style={[styles.bar, { top: Math.max(insets.top + 7, 18) }]}>
          <TrialHud game={game} cancel={close} />
        </View>
      )}
      {(menu === 'lab' || menu === 'report') && game && (
        <Lab
          game={game}
          onClose={close}
          onApply={load}
          onTest={() => {
            game.beginTrial(() => setMenu('report'))
            if (game.trial) {
              game.feedback.beginRide()
              setMenu('test')
            }
          }}
          hud={hud}
          onHud={(mode) => {
            book.hud = mode
            setHud(mode)
          }}
        />
      )}
      {game && busy && waiting && !error && <Passage reduced={game.options.reducedMotion} />}
      {((busy && !game) || error !== '') && (
        <View style={styles.loading}>
          <View style={styles.seal} />
          <Text style={styles.kicker}>UNBOUNDED</Text>
          {!!error && (
            <>
              <Text selectable style={styles.error}>
                {error}
              </Text>
              <Pressable style={styles.chip} accessibilityRole="button" onPress={retry}>
                <Text style={styles.title}>Try again</Text>
              </Pressable>
            </>
          )}
        </View>
      )}
    </View>
  )
}
export default function App() {
  const [revision, set] = useState(0)
  return (
    <SafeAreaProvider>
      <Play key={revision} retry={() => set((x) => x + 1)} />
    </SafeAreaProvider>
  )
}
const styles = StyleSheet.create({
  all: { flex: 1, backgroundColor: '#092534' },
  bar: {
    position: 'absolute',
    left: 18,
    right: 18,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 35,
    paddingHorizontal: 13,
    gap: 7,
    borderRadius: 22,
    backgroundColor: '#09293e83',
    borderWidth: 0.8,
    borderColor: '#f6f7ed55',
  },
  cross: { backgroundColor: '#3c3030b0', borderColor: '#ffeab1', transform: [{ scale: 0.95 }] },
  title: { color: '#fffef2', fontWeight: '500', letterSpacing: 0.45, fontSize: 13 },
  kicker: { color: '#ffeab1', fontWeight: '600', fontSize: 12, letterSpacing: 4 },
  loading: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#092534',
    gap: 24,
    padding: 24,
  },
  ripple: {
    position: 'absolute',
    left: '50%',
    top: '62.5%',
    width: 112,
    height: 112,
    marginLeft: -56,
    marginTop: -56,
    borderRadius: 56,
    borderWidth: 1.25,
    borderColor: '#ffebae',
    backgroundColor: '#ffe2a216',
  },
  seal: {
    width: 54,
    height: 54,
    borderRadius: 29,
    borderWidth: 2,
    borderColor: '#ffeab1',
    borderBottomColor: '#e9422c',
  },
  error: { color: 'white', fontSize: 15, lineHeight: 22 },
})
