import { useEffect, useRef, useState, useCallback } from 'react'
import {
  AppState,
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
import { defaults, titles, type Signature, type Family } from './src/core/config'
import { readJournal, currentSpot, storageKey } from './src/core/journal'
import { Game } from './src/runtime/game'
import { Pad } from './src/ui/Pad'
import { Lab, type Hud } from './src/ui/Lab'
import { Sign, Wayfinder } from './src/ui/Wayfinder'
import { Telemetry, TrialHud } from './src/ui/Telemetry'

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
  const [busy, setBusy] = useState(true)
  const [waiting, setWaiting] = useState(false)
  useEffect(() => {
    // Leave the previous frame visible during a quick world switch.
    if (!game || !busy) {
      setWaiting(false)
      return
    }
    const delay = setTimeout(() => setWaiting(true), 215)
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
    const page = book.pages[world.family]
    if (page.world.seed !== world.seed) page.mark = undefined
    page.world = world
    page.last = currentSpot(session.sim)
    book.current = world.family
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
        const page = book.pages[book.current]
        await session.start(page.world, page.last)
        if (gone) return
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
  async function load(s: Signature) {
    if (!game || busy) return
    save()
    const old = journal.current.pages[s.family]
    const spot = s.seed === old.world.seed ? old.last : undefined
    setBusy(true)
    setMenu(null)
    try {
      await game.load(s, spot)
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }
  const book = journal.current
  const visit = (f: Family) => {
    if (f === spec.family) close()
    else void load(book.pages[f].world)
  }
  return (
    <View style={styles.all}>
      <StatusBar hidden />
      <Canvas
        ref={ref}
        style={StyleSheet.absoluteFill}
        android={{ backingView: 'SurfaceView', opaque: true }}
      />
      {game && !menu && !busy && !error && (
        <>
          <Pad
            width={width}
            height={height}
            bottom={insets.bottom}
            game={game}
            onLab={openLab}
            onWorld={openWorld}
          />
          <View pointerEvents="box-none" style={[styles.bar, { top: Math.max(insets.top + 7, 18) }]}>
            <Pressable
              onPress={openWorld}
              hitSlop={9}
              style={styles.chip}
              accessibilityRole="button"
              accessibilityLabel="Worlds"
            >
              <Sign family={spec.family} size={19} />
              <Text style={styles.title}>{titles[spec.family]}</Text>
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
            book.pages[spec.family].mark = currentSpot(game.sim)
            close()
          }}
          onReturn={() => {
            const s = book.pages[spec.family].mark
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
      {((busy && (!game || waiting)) || error !== '') && (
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
