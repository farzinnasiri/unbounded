import { Fragment, useEffect, useReducer, useRef, useState } from 'react'
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Clipboard from 'expo-clipboard'
import {
  defaults,
  ranges,
  signature,
  titles,
  type DebugFlags,
  type Law,
  type Options,
  type Signature,
} from '../core/config'
import type { Game } from '../runtime/game'
import { chartTitle, synthesize } from '../core/atlas'
import { Overview } from './Telemetry'
import { Button, Choice, Section, Slider, Toggle, color, shared, type Scale } from './labControls'

export type Hud = 'hidden' | 'fps' | 'full'
type Props = {
  game: Game
  onClose: () => void
  onTest: () => void
  onApply: (s: Signature) => Promise<void>
  hud: Hud
  onHud: (mode: Hud) => void
}

const tabs = ['World', 'View', 'Debug', 'Stats'] as const
const laws: Record<Law, Scale> = {
  gravity: ['Gravity', 0.05, ' m/s²'],
  friction: ['Friction', 0.001],
  lift: ['Lift', 0.01],
  drag: ['Drag', 0.01],
  density: ['Air density', 0.01, ' kg/m³'],
  wind: ['Wind speed', 0.1, ' m/s'],
  bearing: ['Wind bearing', 1, '°'],
  convection: ['Convection', 0.1, ' m/s'],
  haze: ['Haze', 0.01],
  hour: ['Hour', 0.25, 'clock'],
  wavelength: ['Wavelength', 1, ' m'],
  relief: ['Relief', 1, ' m'],
  uplift: ['Regional uplift', 0.01],
  faulting: ['Fault blocks', 0.01],
  undercut: ['Undercut beds', 0.01],
  warp: ['Warp', 0.01],
  erosion: ['Erosion', 0.01],
  basin: ['Basin', 0.01],
  hardness: ['Hardness', 0.01],
  temperature: ['Temperature', 0.5, ' °C'],
  precipitation: ['Precipitation', 0.01],
  salinity: ['Salinity', 0.01],
  geothermal: ['Geothermal flux', 0.01],
  tide: ['Fluid depth', 1, ' m'],
  recursion: ['Recursion', 0.01],
  polarity: ['Attraction', 0.01],
  roundness: ['Roundness', 0.01],
  specificGravity: ['Fluid density', 0.01, '×'],
  viscosity: ['Fluid drag', 0.01, '×'],
  freezeAt: ['Freezes at', 1, ' °C'],
}
const groups = {
  Motion: ['gravity', 'friction', 'lift', 'drag'],
  'Air & light': ['density', 'wind', 'bearing', 'convection', 'haze', 'hour'],
  'Shape of space': ['recursion', 'roundness', 'polarity'],
  'Climate & deposits': ['temperature', 'precipitation', 'salinity', 'geothermal'],
  Fluid: ['tide', 'specificGravity', 'viscosity', 'freezeAt'],
  Terrain: [
    'wavelength',
    'relief',
    'uplift',
    'faulting',
    'undercut',
    'warp',
    'erosion',
    'basin',
    'hardness',
  ],
} satisfies Record<string, Law[]>
const camera = [
  ['sensitivity', ['Steering sensitivity', 0.05, '×'], [0.35, 2]],
  ['follow', ['Follow distance', 0.01, '×'], [0.68, 1.6]],
  ['bank', ['Camera bank', 0.05, '×'], [0, 2]],
  ['fov', ['Field of view', 1, '°'], [45, 85]],
] as const
const layers: Record<keyof DebugFlags, string> = {
  collision: 'Collision',
  normals: 'Surface normals',
  wind: 'Wind vectors',
  motion: 'Motion vectors',
  chunks: 'Terrain chunks',
  lod: 'Level of detail',
}

function ViewSettings({ game, refresh }: { game: Game; refresh: () => void }) {
  const { options } = game
  function change(patch: Partial<Options>) {
    Object.assign(options, patch)
    refresh()
  }
  return (
    <>
      <Section>Rendering</Section>
      <Choice
        items={{ eco: 'Eco', balanced: 'Balanced', ultra: 'Ultra' }}
        value={options.quality}
        onChange={(quality) => change({ quality })}
      />
      <Toggle
        label="Adaptive resolution"
        value={options.adaptive}
        onChange={(adaptive) => change({ adaptive })}
      />
      <Slider
        scale={['Resolution', 0.05, '×']}
        range={[0.45, 1.35]}
        value={options.resolution}
        onChange={(resolution) => change({ resolution })}
      />
      <Slider
        scale={['Draw distance', 25, ' m']}
        range={[400, 2000]}
        value={options.distance}
        onChange={(distance) => change({ distance })}
      />
      <Section>Sound & touch</Section>
      <Slider
        scale={['Volume', 0.05, '']}
        range={[0, 1]}
        value={options.volume}
        onChange={(volume) => change({ volume })}
      />
      <Toggle
        label="Haptics"
        value={options.haptics}
        onChange={(haptics) => {
          change({ haptics })
          game.feedback.testHaptics(haptics)
        }}
      />
      <Section>Controls & camera</Section>
      <Toggle
        label="Reduced motion"
        value={options.reducedMotion}
        onChange={(reducedMotion) => change({ reducedMotion })}
      />
      {camera.map(([key, scale, range]) => (
        <Slider
          key={key}
          scale={scale}
          range={range}
          value={options[key]}
          onChange={(value) => change({ [key]: value })}
        />
      ))}
    </>
  )
}

function DebugSettings({
  flags,
  hud,
  onHud,
  refresh,
}: Pick<Props, 'hud' | 'onHud'> & { flags: DebugFlags; refresh: () => void }) {
  return (
    <>
      <Section>In-game display</Section>
      <Choice items={{ hidden: 'Off', fps: 'FPS', full: 'Live' }} value={hud} onChange={onHud} />
      <Text style={[shared.note, { marginTop: 8 }]}>
        Live shows frame timing, movement and forces four times a second.
      </Text>
      <Section>World overlays</Section>
      {(Object.keys(layers) as (keyof DebugFlags)[]).map((key) => (
        <Toggle
          key={key}
          label={layers[key]}
          value={flags[key]}
          onChange={(value) => {
            flags[key] = value
            refresh()
          }}
        />
      ))}
    </>
  )
}

function JsonEditor({
  text,
  onChange,
  onCancel,
  onImport,
}: {
  text: string
  onChange: (text: string) => void
  onCancel: () => void
  onImport: (s: Signature) => void
}) {
  const [notice, setNotice] = useState('')
  const { height } = useWindowDimensions()
  let valid: Signature | undefined
  let error = ''
  try {
    valid = signature(JSON.parse(text))
  } catch (e) {
    error =
      e instanceof Error && !(e instanceof SyntaxError)
        ? e.message
        : 'Invalid JSON. Check the quotes, braces and commas.'
  }
  async function copy() {
    try {
      if (await Clipboard.setStringAsync(text)) {
        setNotice('Copied to clipboard.')
        return
      }
    } catch {}
    setNotice('Clipboard unavailable. Select and copy the text below.')
  }
  async function paste() {
    try {
      const pasted = await Clipboard.getStringAsync()
      if (pasted) {
        onChange(pasted)
        setNotice('')
        return
      }
    } catch {}
    setNotice('No clipboard text available. Paste directly into the field below.')
  }
  return (
    <View style={styles.editor}>
      <Section>World signature</Section>
      <Text style={shared.note}>Import a signature to edit its laws before applying it.</Text>
      <View style={shared.row}>
        <Button title="Copy JSON" disabled={!valid} onPress={copy} />
        <Button title="Paste JSON" onPress={paste} />
      </View>
      {!!notice && (
        <Text accessibilityLiveRegion="polite" style={shared.note}>
          {notice}
        </Text>
      )}
      <TextInput
        multiline
        accessibilityLabel="World JSON"
        value={text}
        onChangeText={(value) => {
          setNotice('')
          onChange(value)
        }}
        autoCorrect={false}
        autoCapitalize="none"
        spellCheck={false}
        textAlignVertical="top"
        selectionColor={color.mint}
        style={[
          styles.field,
          shared.mono,
          styles.json,
          { height: Math.max(145, Math.min(height * 0.42, 380)) },
        ]}
      />
      <Text
        accessibilityLiveRegion="polite"
        style={[shared.note, { color: valid ? color.mint : color.coral }]}
      >
        {valid ? chartTitle(valid) + ' · Seed ' + valid.seed : error}
      </Text>
      <View style={shared.row}>
        <Button title="Cancel" onPress={onCancel} />
        <Button
          primary
          title="Import JSON"
          disabled={!valid}
          onPress={() => {
            if (valid) onImport(valid)
          }}
        />
      </View>
    </View>
  )
}

const edit = (s: Signature) => ({ ...s, seed: String(s.seed) })

export function Lab({ game, onClose, onApply, onTest, hud, onHud }: Props) {
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const compact = height < 480 || width < 360
  const pad = compact ? 7 : width >= 850 ? 20 : 12
  const original = game.sim.world.spec
  const [draft, setDraft] = useState(() => edit(original))
  const [json, setJson] = useState<string | null>(null)
  const [tab, setTab] = useState<(typeof tabs)[number]>(game.trial ? 'Stats' : 'World')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [tiny, setTiny] = useState(false)
  const [, redraw] = useReducer((n) => n + 1, 0)
  const pending = useRef<number | null>(null)

  // Coalesce slider moves. In particular a resolution change can reallocate render targets.
  function refresh() {
    redraw()
    if (pending.current === null)
      pending.current = requestAnimationFrame(() => {
        pending.current = null
        game.refresh()
      })
  }
  useEffect(
    () => () => {
      if (pending.current !== null) cancelAnimationFrame(pending.current)
    },
    [],
  )

  const seed = Number(draft.seed)
  const valid = /^\d+$/.test(draft.seed) && seed <= 0xffffffff
  const newStart =
    seed !== original.seed || draft.family !== original.family || draft.atlas !== original.atlas
  const dirty =
    newStart ||
    !valid ||
    (json !== null && json !== JSON.stringify({ ...draft, seed }, null, 2)) ||
    (Object.keys(ranges) as Law[]).some((key) => draft[key] !== original[key])
  const worldTab = tab === 'World' && json === null
  function select(s: Signature) {
    setDraft(edit(s))
    setJson(null)
    setError('')
  }
  async function apply() {
    if (!valid || busy) return
    setBusy(true)
    try {
      await onApply(signature({ ...draft, seed }))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not apply this world.')
    } finally {
      setBusy(false)
    }
  }

  const footer = worldTab && (
    <View style={[styles.footer, compact && styles.tight]}>
      {!!error && <Text style={styles.warn}>{error}</Text>}
      <View style={shared.row}>
        <Button
          title="Reset"
          label={'Reset ' + (draft.atlas === undefined ? titles[draft.family] : 'world ' + draft.atlas)}
          onPress={() =>
            select(draft.atlas === undefined ? defaults[draft.family] : synthesize(draft.atlas))
          }
        />
        <Button
          title={busy ? 'Applying…' : 'Apply world'}
          disabled={!valid || busy}
          primary
          onPress={apply}
        />
      </View>
    </View>
  )

  return (
    <KeyboardAvoidingView
      style={StyleSheet.absoluteFill}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Pressable
        style={styles.backdrop}
        onPress={onClose}
        disabled={busy}
        accessible={false}
        tabIndex={-1}
      />
      <View
        pointerEvents="box-none"
        style={[
          styles.area,
          {
            paddingLeft: insets.left + pad,
            paddingRight: insets.right + pad,
            paddingTop: Math.max(insets.top, pad),
            paddingBottom: Math.max(insets.bottom, pad),
            alignItems: width >= 850 ? 'flex-end' : 'center',
          },
        ]}
      >
        <View
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
          style={styles.panel}
          onLayout={(e) => setTiny(e.nativeEvent.layout.height < 300)}
        >
          <View style={[styles.header, compact && styles.tight]}>
            <View style={shared.row}>
              <View style={styles.heading}>
                <Text accessibilityRole="header" style={styles.title}>
                  {game.trial ? 'Ride report' : 'Field lab'}
                </Text>
                <Text style={styles.status}>PAUSED</Text>
              </View>
              <Button
                title={dirty ? 'Discard edits' : 'Resume'}
                label={dirty ? 'Discard world edits and resume' : 'Resume'}
                disabled={busy}
                onPress={onClose}
              />
            </View>
          </View>
          {!game.trial && (
            <View style={styles.tabs}>
              {tabs.map((name) => (
                <Pressable
                  key={name}
                  accessibilityRole="tab"
                  accessibilityLabel={name}
                  aria-selected={tab === name}
                  onPress={() => setTab(name)}
                  style={({ pressed }) => [
                    styles.tab,
                    name === tab && styles.active,
                    pressed && shared.dim,
                  ]}
                >
                  <Text style={[styles.tabName, name === tab && { color: color.mint }]}>{name}</Text>
                </Pressable>
              ))}
            </View>
          )}
          <ScrollView
            key={tab === 'World' && json !== null ? 'JSON' : tab}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            style={styles.scroll}
            contentContainerStyle={[styles.content, compact && { paddingHorizontal: 13 }]}
          >
            {tab === 'View' && <ViewSettings game={game} refresh={refresh} />}
            {tab === 'Debug' && (
              <DebugSettings flags={game.flags} hud={hud} onHud={onHud} refresh={refresh} />
            )}
            {tab === 'Stats' && <Overview game={game} onTest={onTest} dirty={dirty} />}
            {tab === 'World' &&
              (json !== null ? (
                <JsonEditor
                  text={json}
                  onChange={setJson}
                  onImport={select}
                  onCancel={() => setJson(null)}
                />
              ) : (
                <>
                  <Section>{draft.atlas === undefined ? 'Family' : 'From world ' + draft.atlas}</Section>
                  <Choice
                    items={titles}
                    value={draft.family}
                    onChange={(family) => select(defaults[family])}
                  />
                  <Text style={[shared.label, styles.seedLabel]}>Terrain seed</Text>
                  <View style={shared.row}>
                    <TextInput
                      accessibilityLabel="Seed"
                      keyboardType="number-pad"
                      returnKeyType="done"
                      autoCorrect={false}
                      value={draft.seed}
                      selectTextOnFocus
                      selectionColor={color.mint}
                      onChangeText={(seed) => setDraft((current) => ({ ...current, seed }))}
                      style={[styles.field, styles.seed, !valid && { borderColor: color.coral }]}
                    />
                    <Button
                      title="Randomize"
                      label="Randomize seed"
                      onPress={() =>
                        setDraft({ ...draft, seed: String(Math.floor(Math.random() * 0x100000000)) })
                      }
                    />
                    <Button
                      title="JSON"
                      label="Edit world JSON"
                      disabled={!valid}
                      onPress={() => setJson(JSON.stringify(signature({ ...draft, seed }), null, 2))}
                    />
                  </View>
                  <Text style={[shared.note, styles.help, !valid && styles.warn]}>
                    {!valid
                      ? 'Use a whole number from 0 to 4,294,967,295.'
                      : newStart
                        ? 'A new seed or family resets your starting point.'
                        : 'Law edits keep your current location.'}
                  </Text>
                  {Object.entries(groups).map(([name, keys]) => (
                    <Fragment key={name}>
                      <Section>{name}</Section>
                      {keys.map((key) => (
                        <Slider
                          key={key}
                          scale={laws[key]}
                          range={ranges[key]}
                          value={draft[key]}
                          onChange={(value) => setDraft((current) => ({ ...current, [key]: value }))}
                        />
                      ))}
                    </Fragment>
                  ))}
                </>
              ))}
            {tiny && footer}
          </ScrollView>
          {!tiny && footer}
        </View>
      </View>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: '#03192445' },
  area: { flex: 1, justifyContent: 'center' },
  panel: {
    flex: 1,
    maxHeight: 810,
    width: '100%',
    maxWidth: 452,
    borderWidth: 1,
    borderColor: '#d1e6d942',
    backgroundColor: '#092836f7',
    borderRadius: 24,
    overflow: 'hidden',
  },
  header: { paddingTop: 15, paddingHorizontal: 19, paddingBottom: 4 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap', flexShrink: 1 },
  title: { fontFamily: Platform.OS === 'ios' ? 'Georgia' : 'serif', fontSize: 28, color: color.ivory },
  status: { fontSize: 10, letterSpacing: 1.55, fontWeight: '700', color: color.brass },
  tabs: { flexDirection: 'row', paddingHorizontal: 10, borderBottomWidth: 1, borderColor: color.line },
  tab: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 2,
    borderColor: 'transparent',
  },
  active: { borderColor: color.mint },
  tabName: { fontSize: 14, fontWeight: '600', color: color.muted },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 19, paddingBottom: 22 },
  footer: { paddingVertical: 13, paddingHorizontal: 19, borderTopWidth: 1, borderColor: color.line },
  tight: { paddingHorizontal: 13, paddingVertical: 6 },
  seedLabel: { marginTop: 14, marginBottom: 6 },
  field: {
    backgroundColor: color.well,
    borderColor: color.line,
    borderWidth: 1,
    borderRadius: 12,
    color: color.ivory,
    paddingHorizontal: 11,
    paddingVertical: 8,
    fontSize: 16,
  },
  seed: { flex: 1, minWidth: 0, minHeight: 42, fontVariant: ['tabular-nums'] },
  json: { fontSize: 13, lineHeight: 19 },
  editor: { gap: 10 },
  help: { marginTop: 8 },
  warn: { color: color.coral, fontSize: 12, lineHeight: 18 },
})
