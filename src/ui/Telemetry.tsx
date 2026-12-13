import { useEffect, useMemo, useReducer, useState } from 'react'
import { Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { substance } from '../core/surface'
import { speed, HZ } from '../core/sim'
import type { Game } from '../runtime/game'
import type { Hud } from './Lab'
import { Button, Section, color, shared } from './labControls'
import * as Clipboard from 'expo-clipboard'
import * as Device from 'expo-device'

const ms = (n: number | null) => (n === null ? '—' : n.toFixed(2))
const hz = (n: number) => (n ? n.toFixed(1) + ' Hz' : '—')

// One bar per submitted frame. Keep the ordinate fixed so a stall can't rescale the trace.
function FrameGraph({ game, small = false }: { game: Game; small?: boolean }) {
  const count = small ? 64 : 120
  const samples = game.metrics.recent(count)
  const paths = ['', '', '']
  samples.forEach((value, i) => {
    const band = value > 1000 / 30 ? 2 : value > 18 ? 1 : 0
    paths[band] += `M${count - samples.length + i + 0.5} 50V${Math.max(0, 50 - value).toFixed(2)}`
  })
  return (
    <View
      style={styles.graph}
      accessible
      accessibilityLabel={`Submission intervals, last ${samples.length} frames`}
    >
      <Svg width="100%" height={small ? 28 : 64} viewBox={`0 0 ${count} 50`} preserveAspectRatio="none">
        {paths.map((d, i) =>
          d ? (
            <Path
              key={i}
              d={d}
              fill="none"
              stroke={[color.mint, color.brass, color.coral][i]}
              strokeWidth={0.74}
            />
          ) : null,
        )}
        <Path d={`M0 33.33H${count}`} stroke={color.ivory} strokeWidth={1} strokeDasharray="1.5 1.5" />
      </Svg>
    </View>
  )
}

function pose(game: Game) {
  const { p, world } = game.sim
  return {
    contact:
      p.planing > 0.42
        ? 'Skimming'
        : p.immersion > 0.5
          ? 'Swimming'
          : p.grounded
            ? substance(game.sim.surface)
            : 'Airborne',
    speed: speed(p).toFixed(1) + ' m/s',
    altitude: p.y.toFixed(1) + ' m',
    agl: Math.max(0, p.y - world.height(p.x, p.z)).toFixed(1) + ' m',
  }
}

function Forces({ game, small = false }: { game: Game; small?: boolean }) {
  const { forces, wind } = game.sim
  const size = small ? [styles.cell, styles.small] : styles.cell
  const format = (n: number) => (Math.abs(n) < 0.05 ? '0.0' : n.toFixed(Math.abs(n) < 1000 ? 1 : 0))
  return (
    <View style={styles.table}>
      <View style={styles.line}>
        {['m/s²', 'X', 'Y', 'Z'].map((name, i) => (
          <Text key={name} style={[size, i === 0 && styles.first, { color: color.brass }]}>
            {name}
          </Text>
        ))}
      </View>
      {Object.entries({ ...forces, wind }).map(([name, v]) => {
        const air = name === 'wind'
        return (
          <View key={name} style={styles.line}>
            <Text style={[size, styles.first, { color: air ? color.mint : color.muted }]}>
              {air
                ? game.sim.p.immersion > 0.5
                  ? 'Flow m/s'
                  : 'Wind m/s'
                : name[0].toUpperCase() + name.slice(1)}
            </Text>
            {[v.x, v.y, v.z].map((n, i) => (
              <Text key={i} style={[size, air && { color: color.mint }]}>
                {format(n)}
              </Text>
            ))}
          </View>
        )
      })}
    </View>
  )
}

function Live({ game }: { game: Game }) {
  const { width, height } = useWindowDimensions()
  const wide = height < 475 && width >= 540
  const m = game.metrics.live
  const p = pose(game)
  return (
    <View pointerEvents="none" style={[styles.live, wide && styles.wide]}>
      <View style={[styles.summary, wide && { width: 192 }]}>
        <View style={shared.row}>
          <Text style={[styles.small, { color: color.mint }]}>{p.contact}</Text>
          <Text style={styles.small}>{p.speed}</Text>
        </View>
        <View style={shared.row}>
          <Text style={styles.small}>Alt {p.altitude}</Text>
          <Text style={styles.small}>AGL {p.agl}</Text>
        </View>
        <FrameGraph game={game} small />
        <View style={shared.row}>
          <Text style={styles.small}>{ms(m.interval)} ms</Text>
          <Text style={styles.small}>Sim {hz(m.ticks)}</Text>
        </View>
        <View style={shared.row}>
          <Text style={styles.small}>CPU sim / draw</Text>
          <Text style={styles.small}>
            {ms(m.simulation)} / {ms(m.render)} ms
          </Text>
        </View>
        <View style={shared.row}>
          <Text style={styles.small}>
            GPU {ms(m.gpu)}
            {m.gpu !== null ? ' ms' : ''}
          </Text>
          <Text style={styles.small}>Lost {m.dropped.toFixed(2)} s</Text>
        </View>
      </View>
      <Forces game={game} small />
    </View>
  )
}

export function Telemetry({ game, hud, open }: { game: Game; hud: Hud; open: () => void }) {
  // Poll the short trace independently from the renderer. Only the paused lab sorts percentiles.
  const [, sample] = useReducer((n) => n + 1, 0)
  useEffect(() => {
    if (hud === 'hidden') return
    let previous = Math.round(game.metrics.live.hz)
    const timer = setInterval(() => {
      const now = Math.round(game.metrics.live.hz)
      if (hud === 'full' || now !== previous) sample()
      previous = now
    }, 250)
    return () => clearInterval(timer)
  }, [game, hud])
  if (hud === 'hidden') return null
  const fps = Math.round(game.metrics.live.hz)
  return (
    <View pointerEvents="box-none" style={styles.anchor}>
      <Pressable
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel="Developer mode"
        accessibilityHint="Opens the field lab and pauses play"
        hitSlop={9}
        style={({ pressed }) => [styles.chip, pressed && shared.dim]}
      >
        <View
          style={[
            styles.beacon,
            { backgroundColor: fps > 54 ? color.mint : fps ? color.brass : color.ivory },
          ]}
        />
        <Text style={styles.metric}>{fps || '–'} FPS</Text>
      </Pressable>
      {hud === 'full' && <Live game={game} />}
    </View>
  )
}

export function TrialHud({ game, cancel }: { game: Game; cancel: () => void }) {
  const [, update] = useReducer((n) => n + 1, 0)
  useEffect(() => {
    const timer = setInterval(update, 250)
    return () => clearInterval(timer)
  }, [])
  if (!game.trial) return null
  const remaining = Math.ceil((game.trial.ticks - game.sim.tick) / HZ)
  return (
    <>
      <View style={styles.chip}>
        <Text style={styles.metric}>
          Test · {remaining} s · {Math.round(game.metrics.live.hz) || '–'} FPS
        </Text>
      </View>
      <Pressable
        onPress={cancel}
        hitSlop={9}
        accessibilityRole="button"
        accessibilityLabel="Cancel test"
        style={styles.chip}
      >
        <Text style={styles.metric}>Cancel</Text>
      </Pressable>
    </>
  )
}

function Reading({ label, value }: { label: string; value: string }) {
  return (
    <View style={[shared.row, styles.reading]}>
      <Text style={shared.label}>{label}</Text>
      <Text selectable style={shared.number}>
        {value}
      </Text>
    </View>
  )
}

export function Overview({ game, onTest, dirty }: { game: Game; onTest: () => void; dirty: boolean }) {
  const [stamp, clear] = useReducer((n) => n + 1, 0)
  const [notice, setNotice] = useState('')
  const report = useMemo(() => game.metrics.report(), [game, stamp])
  const audio = game.feedback.report()
  const worst = report.slowestDraw
  async function copyRun() {
    try {
      const payload = {
        version: 1,
        trial: game.trial?.report(),
        replay: game.trial ? undefined : game.recorder.export(),
        platform: Platform.OS,
        model: Platform.OS === 'web' ? null : Device.modelName,
        osVersion: Platform.OS === 'web' ? null : Device.osVersion,
        development: __DEV__,
        world: game.land.world.spec,
        tick: game.sim.tick,
        distanceM: game.sim.distance,
        pose: game.sim.p,
        wind: game.sim.wind,
        surface: game.sim.surface,
        accelerations: game.sim.forces,
        recoveries: game.sim.recoveries,
        options: game.options,
        flags: game.flags,
        adaptiveScale: game.metrics.scale,
        timing: report,
        feedback: game.feedback.report(),
        intervalsMs: game.metrics.recent(1800).map((n) => Math.round(n * 100) / 100),
      }
      const ok = await Clipboard.setStringAsync(JSON.stringify(payload))
      setNotice(ok ? 'Run report copied.' : 'Clipboard unavailable.')
    } catch {
      setNotice('Clipboard unavailable.')
    }
  }
  const m = game.metrics.live,
    p = pose(game)
  const timings = {
    Submit: report.submittedMs,
    'Sim CPU': report.simulationMs,
    'Draw CPU': report.renderCpuMs,
    Prepare: report.prepareCpuMs,
    Encode: report.encodeCpuMs,
    ...(report.presentCallMs.samples ? { Present: report.presentCallMs } : {}),
    GPU: report.gpuMs,
    ...report.gpuPassMs,
  }
  return (
    <>
      {game.trial ? (
        <>
          <Section>30 second test</Section>
          {game.trial.interruptions > 0 && (
            <Text style={shared.note}>The app was backgrounded. Repeat for an uninterrupted sample.</Text>
          )}
          <Reading label="Average submitted" value={hz(game.trial.rate)} />
          <Reading label="Distance" value={Math.round(game.sim.distance) + ' m'} />
          <Text style={shared.note}>Resume returns to your original position and timing trace.</Text>
        </>
      ) : (
        <>
          <View style={{ marginTop: 14, marginBottom: 5 }}>
            <Button title="Run 30 s test" disabled={dirty} onPress={onTest} />
          </View>
          <Text style={shared.note}>
            {dirty
              ? 'Apply or discard world edits before a test.'
              : 'Replay the same inputs from the start using these settings. Your ride stays saved.'}
          </Text>
        </>
      )}
      <Section>Frame pacing</Section>
      <View style={styles.rates}>
        {[
          ['Submitted', hz(m.hz)],
          ['Simulation', hz(m.ticks)],
          ['Dropped', m.dropped.toFixed(2) + ' s'],
        ].map(([label, value]) => (
          <View key={label} style={styles.rate}>
            <Text style={shared.note}>{label}</Text>
            <Text style={styles.rateValue}>{value}</Text>
          </View>
        ))}
      </View>
      <Reading label="Animation callbacks" value={hz(m.callbacks)} />
      <FrameGraph game={game} />
      <Text style={shared.note}>
        Last {Math.min(120, report.samples)} intervals · 16.7 ms guide · 50 ms cap
      </Text>
      <Text style={shared.note}>
        FPS measures render submissions. OS display timing is unavailable. Dropped time is skipped
        simulation time.
      </Text>
      <View style={shared.row}>
        <Button title="Copy run report" onPress={copyRun} primary />
        {!game.trial && (
          <Button
            title="Clear trace"
            onPress={() => {
              game.beginSample()
              clear()
              setNotice('Trace cleared. Resume to sample.')
            }}
          />
        )}
      </View>
      <Text style={shared.note} accessibilityLiveRegion="polite">
        {notice ||
          (game.trial
            ? 'Includes device model, settings, test recipe and frame intervals.'
            : 'Includes device model, world, frame intervals and up to 30 s of movement inputs.')}
      </Text>
      <Section>{`Timings · ${report.samples} samples`}</Section>
      <View style={styles.line}>
        {['ms', 'p50', 'p95', 'p99', 'Max'].map((name, i) => (
          <Text key={name} style={[styles.cell, i === 0 && styles.first, { color: color.brass }]}>
            {name}
          </Text>
        ))}
      </View>
      {Object.entries(timings).map(([label, t]) => (
        <View key={label} style={styles.line}>
          <Text style={[styles.cell, styles.first, { color: color.muted }]}>{label}</Text>
          {[t.p50, t.p95, t.p99, t.worst].map((n, i) => (
            <Text key={i} style={styles.cell}>
              {ms(n)}
            </Text>
          ))}
        </View>
      ))}
      <Text style={shared.note}>
        {report.gpuMs.p50 === null
          ? 'GPU timing unavailable.'
          : 'GPU spans the first to last render pass. Passes can overlap. Terrain compute is separate.'}
      </Text>
      <Section>Audio & touch</Section>
      <Reading
        label="Synth"
        value={audio.error ?? (audio.sampleRate ? audio.sampleRate + ' Hz' : 'Touch to start')}
      />
      <Reading
        label="Sampled peak"
        value={audio.peak ? (20 * Math.log10(audio.peak)).toFixed(1) + ' dBFS' : '—'}
      />
      <Reading label="Haptic API" value={audio.haptics} />
      {audio.coreHaptics?.supported === 1 && (
        <Reading
          label="Pulses since launch"
          value={audio.coreHaptics.started + ' started · ' + audio.coreHaptics.failed + ' failed'}
        />
      )}
      {worst && (
        <>
          <Section>Slowest CPU draw</Section>
          <Reading
            label={'Tick ' + worst.tick + ' · ' + worst.newTiles + ' new tiles'}
            value={ms(worst.drawMs) + ' ms'}
          />
          <Reading label="Scene preparation" value={ms(worst.prepareMs) + ' ms'} />
          <Reading label="Terrain dispatch" value={ms(worst.tileDispatchMs) + ' ms'} />
          <Reading
            label={
              game.land.world.mirror
                ? game.land.weather
                  ? 'Mirror & air'
                  : 'Mirror'
                : game.land.weather
                  ? 'Air & clouds'
                  : 'Offscreen'
            }
            value={ms(worst.offscreenMs) + ' ms'}
          />
          <Reading label="Main scene" value={ms(worst.mainMs) + ' ms'} />
          {worst.presentMs !== null && (
            <Reading label="Present call" value={ms(worst.presentMs) + ' ms'} />
          )}
        </>
      )}
      {!game.trial && (
        <>
          <Section>Since last clear</Section>
          <Reading label="Active time" value={(report.session.activeMs / 1000).toFixed(1) + ' s'} />
          <Reading label="Timed submissions" value={String(report.session.submissions)} />
          <Reading label="Average submitted" value={hz(report.session.averageHz)} />
          <Reading label="Intervals over 25 ms" value={String(report.session.over25Ms)} />
          <Reading label="Intervals over 50 ms" value={String(report.session.over50Ms)} />
          <Reading label="Longest interval" value={ms(report.session.worstMs) + ' ms'} />
        </>
      )}
      <Section>Renderer</Section>
      <Reading label="Render size" value={`${m.width} × ${m.height} px`} />
      <Reading label="Adaptive scale" value={Math.round(game.metrics.scale * 100) + '%'} />
      <Reading
        label="Tracked GPU memory"
        value={m.bytes ? (m.bytes / 1048576).toFixed(1) + ' MiB' : '—'}
      />
      <Reading label="Terrain chunks" value={String(m.chunks)} />
      <Reading label="Draw calls" value={String(m.calls)} />
      <Reading label="Triangles" value={m.triangles.toLocaleString('en-US')} />
      <Section>Traveler</Section>
      <Reading label={p.contact} value={p.speed} />
      <Reading label="Altitude" value={p.altitude} />
      <Reading label="Cloak charge" value={Math.round(100 * game.sim.p.reserve) + '%'} />
      {game.sim.sea > 0 && (
        <Reading label="Depth" value={Math.max(0, game.sim.sea - game.sim.p.y).toFixed(1) + ' m'} />
      )}
      <Reading label="Above ground" value={p.agl} />
      <Reading
        label="Position X / Z"
        value={game.sim.p.x.toFixed(1) + ' / ' + game.sim.p.z.toFixed(1) + ' m'}
      />
      <Reading
        label="Velocity X / Y / Z"
        value={
          [game.sim.p.vx, game.sim.p.vy, game.sim.p.vz].map((n) => n.toFixed(1)).join(' / ') + ' m/s'
        }
      />
      <Reading label="Distance" value={Math.round(game.sim.distance) + ' m'} />
      <Reading label="Recoveries" value={String(game.sim.recoveries)} />
      <Section>Material below</Section>
      <Reading
        label={substance(game.sim.surface)}
        value={game.sim.surface.temperature.toFixed(1) + ' °C air'}
      />
      <Reading
        label="Friction / edge response"
        value={game.sim.surface.grip.toFixed(3) + ' / ' + game.sim.surface.bite.toFixed(2)}
      />
      <Reading
        label="Powder / ice / brine / melt"
        value={[
          game.sim.surface.powder,
          game.sim.surface.ice,
          game.sim.surface.brine,
          game.sim.surface.melt,
        ]
          .map((v) => Math.round(100 * v) + '%')
          .join(' / ')}
      />
      <Section>Forces & local wind</Section>
      <Forces game={game} />
    </>
  )
}

const styles = StyleSheet.create({
  anchor: { alignItems: 'flex-end' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 33,
    paddingHorizontal: 13,
    gap: 8,
    borderRadius: 22,
    backgroundColor: '#09293e90',
    borderWidth: 0.8,
    borderColor: '#f6f7ed55',
  },
  beacon: { width: 6, height: 6, borderRadius: 5 },
  metric: {
    color: '#fffef2',
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.45,
  },
  live: {
    position: 'absolute',
    right: 0,
    top: 41,
    width: 216,
    padding: 10,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#07232ee3',
    gap: 7,
  },
  wide: { flexDirection: 'row', width: 424, gap: 16 },
  summary: { gap: 3, justifyContent: 'space-between', flexGrow: 1 },
  graph: { backgroundColor: color.well, borderRadius: 5, overflow: 'hidden' },
  table: { flexGrow: 1 },
  line: { flexDirection: 'row', alignItems: 'center' },
  cell: {
    flex: 1,
    fontSize: 12,
    lineHeight: 25,
    color: color.ivory,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  small: {
    flexShrink: 1,
    fontSize: 10.5,
    lineHeight: 14,
    color: color.ivory,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  first: { flex: 1.55, textAlign: 'left' },
  rates: { flexDirection: 'row', paddingBottom: 9 },
  rate: { flex: 1, gap: 2 },
  rateValue: { color: color.mint, fontSize: 17, fontWeight: '600', fontVariant: ['tabular-nums'] },
  reading: { minHeight: 32 },
})
