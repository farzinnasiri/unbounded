import { memo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import Svg, { Path, Circle } from 'react-native-svg'
import { synthesize, placeName, region, chartTitle } from '../core/atlas'
import type { Signature } from '../core/config'
import { currentPage, type Journal } from '../core/journal'
import { nextWorld } from '../core/crossing'
import { clamp } from '../core/math'
import { World } from '../core/world'
import { Button, shared, color } from './labControls'

// A few published addresses make the space legible on a first visit.
// They pass through the exact same generator as a code entered by hand.
export const chart = [
  19195, 1799, 5, 3452207199, 3271682946, 2853008715, 6, 40, 47, 3241070133, 3489661085,
].map(synthesize)
const dyes = {
  Lattice: ['#ffda90', '#ca86ad', '#664c99', '#2a2556'],
  Orrery: ['#ffd772', '#ed865f', '#54385f', '#17425c'],
  Prism: ['#fac9ae', '#c695e5', '#386582', '#1b305a'],
  Floes: ['#ffedcd', '#96dfd9', '#1bb1b6', '#1d648b'],
  Sea: ['#78eee7', '#3aabb8', '#127590', '#0a446c'],
  Caldera: ['#ffbb77', '#e76743', '#9b3540', '#56253e'],
  Ice: ['#bbddff', '#89bbed', '#4873b6', '#274974'],
  Sky: ['#ffda8e', '#8fcbae', '#308b86', '#155463'],
  Snow: ['#f9e6d3', '#c1bee5', '#8579ad', '#485476'],
  Mesa: ['#f5d490', '#d18c6a', '#8e5e5c', '#544059'],
  Salt: ['#aef4ff', '#74dce8', '#299fc4', '#10587d'],
}
const Stamp = memo(function Stamp({ spec, selected }: { spec: Signature; selected: boolean }) {
  const palette = dyes[region(spec)]
  if (spec.recursion) {
    const orbs = spec.roundness > 0.28
    const lattice = spec.roundness < 0.72
    return (
      <Svg width={48} height={48} viewBox="0 0 48 48">
        <Circle cx={24} cy={24} r={21} fill={palette[3]} />
        <Circle cx={28} cy={19} r={10} stroke={palette[1]} strokeWidth={0.75} fill="none" />
        {orbs && (
          <>
            <Circle cx={22} cy={23} r={11.8} fill={palette[1]} />
            <Path d="M12 17Q21 27 33 19Q35 28 27 33Q17 38 11 27Q9 22 12 17" fill={palette[2]} />
            <Path
              d="M12 17Q20 9 30 16Q21 12 12 17M6 22Q3 32 27 24Q43 18 39 15Q46 20 24 27Q2 33 6 22"
              fill={palette[0]}
            />
            <Circle cx={36.2} cy={20} r={3.7} fill="#ffefbb" />
            <Circle cx={12} cy={33} r={2.2} fill={palette[0]} />
          </>
        )}
        {lattice && (
          <Path
            d="M11 12h25v25H11z M19 20h9v9h-9z M14 15h3v3h-3z M22 15h3v3h-3z M30 15h3v3h-3z M14 23h3v3h-3z M30 23h3v3h-3z M14 31h3v3h-3z M22 31h3v3h-3z M30 31h3v3h-3z"
            fillRule="evenodd"
            transform={orbs ? 'translate(6 16) scale(.6)' : undefined}
            fill={palette[0]}
          />
        )}
        <Circle
          cx={24}
          cy={24}
          r={23.2}
          stroke={selected ? color.brass : 'transparent'}
          strokeWidth={1.5}
          fill="none"
        />
      </Svg>
    )
  }
  const w = new World(spec)
  // Draw three actual elevation profiles across the same planet, seen
  // along its wind bearing. Limit each profile to the circular print.
  const layers = [0, 1, 2].map((j) => {
    let path = '',
      bottom = ''
    for (let x = -21; x <= 21; x++) {
      const span = Math.sqrt(21 * 21 - x * x)
      const u = x * spec.wavelength * 0.042,
        v = (1 - j) * spec.wavelength * 0.4
      const h = w.height(u * w.air.z + v * w.air.x, v * w.air.z - u * w.air.x)
      const rise = (h - w.sea * 0.54) / Math.max(1, w.heightScale)
      const y = clamp(2 + 6 * j - 12 * rise, -span, span)
      path += 'L' + (24 + x) + ' ' + (24 + y).toFixed(1) + ' '
      bottom = 'L' + (24 + x) + ' ' + (24 + span).toFixed(1) + ' ' + bottom
    }
    return <Path key={j} d={'M' + path.slice(1) + bottom + 'Z'} fill={palette[j + 1]} />
  })
  return (
    <Svg width={48} height={48} viewBox="0 0 48 48">
      <Circle cx={24} cy={24} r={21} fill={palette[0]} />
      <Circle cx={24 + 9 * w.sun.x} cy={17 - 4 * w.sun.y} r={4.5} fill="#fff9d8" />
      {layers}
      <Circle
        cx={24}
        cy={24}
        r={23.2}
        stroke={selected ? color.brass : 'transparent'}
        strokeWidth={1.5}
        fill="none"
      />
    </Svg>
  )
})
type Props = { journal: Journal; visit: (s: Signature) => void }
export function Destinations({ journal, visit }: Props) {
  const [code, setCode] = useState<string | null>(null)
  const valid = code !== null && /^\d{1,10}$/.test(code) && Number(code) <= 0xffffffff
  const here = currentPage(journal).world
  // Keep the most recent address and a pair of different spaces
  // within the first swipe, even in a journal full of earlier visits.
  const entries = journal.visits.map((p) => p.world)
  const offered = (s: Signature) => entries.find((w) => w.atlas === s.atlas) ?? s
  const queue =
    entries.length >= 4
      ? [...entries.slice(0, 2), ...chart.slice(3, 6).map(offered), ...entries, ...chart]
      : [...entries, ...chart]
  const choices = queue.filter((s, i) => queue.findIndex((w) => w.atlas === s.atlas) === i)
  const submit = () => {
    if (valid) visit(synthesize(Number(code)))
  }
  const random = () => {
    visit(nextWorld(journal, chart, Math.floor(Math.random() * 4294967296)))
  }
  return (
    <View style={styles.area}>
      <View style={shared.row}>
        <Text numberOfLines={1} style={styles.heading}>
          {here.atlas === undefined ? 'Discover' : 'World ' + here.atlas}
        </Text>
        <Pressable
          hitSlop={7}
          accessibilityRole="button"
          accessibilityLabel={code === null ? 'Enter world code' : 'Cancel code'}
          onPress={() => setCode(code === null ? '' : null)}
          style={({ pressed }) => pressed && shared.dim}
        >
          <Text style={styles.code}>{code === null ? 'Enter code' : 'Cancel'}</Text>
        </Pressable>
      </View>
      {code !== null ? (
        <View style={shared.row}>
          <TextInput
            autoFocus
            accessibilityLabel="World code"
            placeholder="0 – 4294967295"
            placeholderTextColor={color.muted}
            maxLength={10}
            value={code}
            keyboardType="number-pad"
            returnKeyType="go"
            autoCorrect={false}
            onSubmitEditing={submit}
            onChangeText={setCode}
            style={[styles.field, code !== '' && !valid && { borderColor: color.coral }]}
          />
          <Button title="Travel" primary disabled={!valid} onPress={submit} />
        </View>
      ) : null}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.strip}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Discover a new world"
          onPress={random}
          style={({ pressed }) => [styles.choice, pressed && shared.dim]}
        >
          <View style={styles.compass}>
            <Svg
              width={44}
              height={44}
              viewBox="0 0 44 44"
              fill="none"
              stroke={color.brass}
              strokeWidth={1.25}
            >
              <Circle cx={22} cy={22} r={14} strokeDasharray="1 3" />
              <Path d="M22 4v5m0 26v5M4 22h5m26 0h5" />
              <Path d="M12 32l7-13 13-7-7 13z" fill="#204757" strokeLinejoin="round" />
              <Path d="M19 19l13-7-7 13z" fill={color.brass} strokeLinejoin="round" />
            </Svg>
          </View>
          <Text style={[styles.name, { color: color.brass }]}>New</Text>
          <Text style={styles.kind}>world</Text>
        </Pressable>
        {choices.map((s) => {
          const selected = s.atlas === journal.current
          return (
            <Pressable
              key={s.atlas}
              accessibilityRole="button"
              accessibilityLabel={chartTitle(s)}
              aria-pressed={selected}
              accessibilityState={{ selected }}
              onPress={() => visit(s)}
              style={({ pressed }) => [styles.choice, pressed && shared.dim]}
            >
              <Stamp selected={selected} spec={s} />
              <Text numberOfLines={1} style={[styles.name, selected && { color: color.brass }]}>
                {placeName(s)}
              </Text>
              <Text style={styles.kind}>{region(s)}</Text>
            </Pressable>
          )
        })}
      </ScrollView>
    </View>
  )
}
const styles = StyleSheet.create({
  area: { gap: 8 },
  strip: { minWidth: '100%', justifyContent: 'space-between', gap: 4 },
  heading: {
    fontSize: 11.5,
    color: color.brass,
    textTransform: 'uppercase',
    fontWeight: '600',
    letterSpacing: 1.55,
    flexShrink: 1,
  },
  code: { color: color.mint, fontWeight: '600', fontSize: 13, paddingVertical: 4 },
  field: {
    color: color.ivory,
    paddingHorizontal: 12,
    minHeight: 42,
    flex: 1.8,
    minWidth: 0,
    borderWidth: 1,
    borderRadius: 12,
    borderColor: color.line,
    fontSize: 15,
    fontVariant: ['tabular-nums'],
  },
  choice: { width: 59, alignItems: 'center', gap: 1, paddingBottom: 2 },
  compass: {
    height: 44,
    width: 44,
    borderRadius: 22,
    margin: 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#123b4c',
    borderColor: '#f5d3996a',
    borderWidth: 1,
  },
  name: { color: color.ivory, fontSize: 12.5, fontWeight: '600', marginTop: 3 },
  kind: { color: color.muted, fontSize: 11 },
})
