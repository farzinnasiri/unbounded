import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import Svg, { Circle, Path } from 'react-native-svg'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { titles, type Family } from '../core/config'
import type { Journal } from '../core/journal'
import { Button, shared, color } from './labControls'

type Props = {
  journal: Journal
  onWorld: (family: Family) => void
  close: () => void
  lab: () => void
  onMark: () => void
  onReturn: () => void
  restart: () => void
  randomize: () => void
}
export function Sign({ family, size = 23 }: { family: Family; size?: number }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 42 42"
      fill="none"
      strokeLinecap="round"
      strokeWidth={2.2}
      stroke={color.ivory}
    >
      {family === 'salt' ? (
        <>
          <Circle cx={22} cy={15} r={8} stroke={color.brass} />
          <Path d="M3 23 Q10 19 18 23 T39 22 M5 29 Q13 25 21 29 T37 28 M12 35 Q18 32 27 35" />
        </>
      ) : (
        <>
          <Path d="M5 26 C17 32 22 3 35 9 C42 13 33 23 25 15 M5 32 Q15 37 25 24 T39 25 M6 18 Q12 20 18 10" />
          <Circle cx={8} cy={9} r={2.35} fill={color.brass} stroke="none" />
        </>
      )}
    </Svg>
  )
}
export function Wayfinder({ journal, onWorld, close, lab, onMark, onReturn, restart, randomize }: Props) {
  const inset = useSafeAreaInsets()
  const current = journal.current,
    page = journal.pages[current]
  const web = Platform.OS === 'web'
  return (
    <View style={[styles.veil, { paddingTop: inset.top + 12, paddingBottom: inset.bottom + 12 }]}>
      <Pressable style={StyleSheet.absoluteFill} onPress={close} accessible={false} />
      <View style={styles.sheet}>
        <ScrollView bounces={false} contentContainerStyle={styles.layout}>
          <View style={shared.row}>
            <Text style={styles.kicker}>UNBOUNDED</Text>
            <Button title="Resume" primary onPress={close} />
          </View>
          <View style={styles.worlds}>
            {(['salt', 'wind'] as const).map((f) => (
              <Pressable
                accessibilityRole="button"
                key={f}
                accessibilityLabel={titles[f]}
                accessibilityState={{ selected: current === f }}
                onPress={() => onWorld(f)}
                style={({ pressed }) => [
                  styles.card,
                  { backgroundColor: f === 'salt' ? '#104969' : '#105052' },
                  current === f && styles.current,
                  pressed && shared.dim,
                ]}
              >
                <Sign family={f} size={34} />
                <Text style={styles.name}>{titles[f]}</Text>
                <Text style={[shared.number, { color: current === f ? color.brass : color.muted }]}>
                  № {journal.pages[f].world.seed}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.actions}>
            <Button title="New seed" onPress={randomize} />
            <Button title="Return to start" onPress={restart} />
            <Button title={page.mark ? 'Move mark here' : 'Mark this spot'} onPress={onMark} />
            <Button title="Return to mark" disabled={!page.mark} onPress={onReturn} />
          </View>
          <View style={styles.legend}>
            <Text style={shared.note}>
              {current === 'salt'
                ? 'Push the left stick to run. Lean sideways to carve. Pull back to slow down.'
                : 'Run downhill to take off. Push to dive, release to glide and pull back to flare. Follow gold threads for lift.'}
            </Text>
            <Text style={shared.note}>
              {current === 'salt'
                ? 'Slide up for grip or down for drift. Tap Jump to clear a lip. Drag the scenery to look around.'
                : 'Tap Jump to take off. Hold to catch air. Slide down to tuck or up to glide. Drag the scenery to look around.'}
            </Text>
            {web && (
              <Text style={[shared.note, { color: color.brass }]}>
                WASD / arrows · Drag to look · Q E or scroll to tune · Space to jump · Shift to brake · M
                for worlds · L for lab · R to restart
              </Text>
            )}
          </View>
          <Button title="Field lab" onPress={lab} />
        </ScrollView>
      </View>
    </View>
  )
}
const styles = StyleSheet.create({
  veil: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#071a2a57',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  sheet: {
    maxHeight: '100%',
    width: '100%',
    maxWidth: 404,
    borderRadius: 29,
    overflow: 'hidden',
    backgroundColor: '#082735f7',
    borderWidth: 1,
    borderColor: color.line,
  },
  layout: { padding: 20, gap: 16 },
  kicker: { fontSize: 12, letterSpacing: 3.3, fontWeight: '600', color: color.brass },
  worlds: { flexDirection: 'row', gap: 10 },
  card: {
    flex: 1,
    borderWidth: 1.3,
    borderColor: color.line,
    borderRadius: 20,
    paddingVertical: 17,
    paddingHorizontal: 13,
    gap: 7,
  },
  current: { borderColor: color.brass },
  name: {
    fontFamily: Platform.select({ ios: 'Georgia', default: 'serif' }),
    color: color.ivory,
    fontSize: 21,
    marginTop: 8,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  legend: { borderTopColor: color.line, borderTopWidth: 1, paddingTop: 15, gap: 7 },
})
