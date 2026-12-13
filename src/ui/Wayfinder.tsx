import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native'
import Svg, { Circle, Path } from 'react-native-svg'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { travelers, titles, type Attire, type Family, type Signature } from '../core/config'
import { Destinations } from './Destinations'
import { iceCover, liquidLevel } from '../core/fluid'
import { currentPage, type Journal } from '../core/journal'
import { Button, shared, color } from './labControls'

type Props = {
  journal: Journal
  onWorld: (world: Signature) => void
  onTraveler: (choice: Attire) => void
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
// Small silhouettes match the three cuts of the moving drawing.
function Crest({ id }: { id: Attire }) {
  return (
    <Svg width={72} height={57} viewBox="0 0 84 66" fill="none">
      {id === 'ibis' ? (
        <>
          <Path fill="#1e1928" d="M25 25Q49 12 74 23Q68 31 51 31L48 39L32 46L31 31L8 30Z" />
          <Path fill="#ad4e31" d="M38 26L56 25L50 35L42 36Z" />
          <Path fill="#ef4126" d="M5 30L42 12Q58 14 78 22Q51 19 5 30Z" />
          <Path fill="#a71f23" d="M42 12Q65 15 78 22L52 22Z" />
          <Path d="M42 12Q30 2 17 10T2 6" stroke="#fe5a39" strokeWidth={2} />
          <Circle cx={42} cy={12} r={2.2} fill="#ffdb85" />
          <Path fill="#ec3821" d="M31 33L50 34L56 31L54 40L74 57L28 63L9 56L33 41Z" />
          <Path fill="#991925" d="M29 36L53 40L33 44L21 50L50 44L27 64L9 56L32 42Z" />
          <Path d="M44 47Q47 64 58 45Q48 58 44 47Z" fill="#ffcb68" />
        </>
      ) : id === 'kite' ? (
        <>
          <Path fill="#f45326" d="M22 22 Q30 4 69 7 Q54 19 54 42L30 44Z" />
          <Path fill="#ffca66" d="M29 26 Q43 11 67 8Q53 19 53 41L37 41Z" />
          <Path fill="#280f21" d="M32 26Q42 15 58 14L51 39L37 42Z" />
          <Path fill="#ffda87" d="M40 23L42 26L40 30L38 26ZM49 24L50 26L49 28L48 26Z" />
          <Path d="M71 7q6-3 9 2q-6 2-9-2Z" stroke="#ffd889" strokeWidth={1.6} />
          <Path fill="#a81921" d="M21 21Q39 42 51 36L76 54L41 58L5 55L29 37Z" />
          <Path fill="#ff491d" d="M50 34L25 53L8 60L34 55L54 62L77 55L60 42Z" />
          <Path d="M17 56L55 34" stroke="#ffe1a0" strokeWidth={1.6} />
        </>
      ) : (
        <>
          <Path fill="#d78c59" d="M31 16L55 17L51 27L55 31L51 32L48 39L41 39L37 47L26 40L31 34Z" />
          <Path fill="#9c4937" d="M28 24L37 25L37 32L46 39L37 45L27 39Z" />
          <Path
            fill="#101728"
            d="M30 37Q21 27 24 20Q11 25 6 19Q18 19 24 12L17 11Q28 4 41 8Q48 3 55 10L63 9Q61 15 55 15Q64 18 58 23Q56 16 48 19Q41 18 36 27L33 23L32 34Z"
          />
          <Path d="M16 17Q30 10 34 14M37 9Q48 12 38 16" stroke="#35516a" strokeWidth={1.7} />
          <Circle cx={33} cy={31} r={2.1} stroke="#ffc363" strokeWidth={1.6} />
          <Path d="M27 33L41 40L59 36L57 43L72 57L28 63L8 55L24 42L18 37L24 37Z" fill="#ff4a26" />
          <Path d="M23 39L47 42L66 48L42 46L11 56L29 45Z" fill="#9e1725" />
          <Circle cx={37} cy={54} r={5} stroke="#ffd775" strokeWidth={1.6} />
        </>
      )}
    </Svg>
  )
}

// A field note about the current laws. Edited and imported worlds get
// the same clues as a published discovery, without inspecting its name.
function fieldNote(s: Signature) {
  const wet = liquidLevel(s) > 1
  if (iceCover(s) > 0.4)
    return 'Skim the channels at speed. Swim toward a low shelf and tap Vault to climb out.'
  if (s.recursion > 0) {
    if (wet && s.specificGravity < 0.35)
      return 'The liquid barely supports you. Approach fast and shallow to skim, or tuck to slip beneath it.'
    if (s.density === 0)
      return 'No air to catch. Surge on the ground and jump. Gravity curves your path near the formations.'
    if (wet && s.specificGravity > 1.3)
      return 'The dense liquid pushes you back to the surface. Aim down at speed to break through.'
    const tide = s.polarity > 0 ? 'draws you in' : 'pushes you away'
    if (s.polarity && s.convection > 0)
      return s.roundness > 0.5
        ? 'Follow the orbiting dust. Gravity ' + tide + ' near each cluster.'
        : 'Catch the rising threads in the openings. Gravity ' + tide + ' near each cluster.'
  }
  if (wet) return 'Swim forward. Slide to dive or rise. Hold Kick to break the surface.'
  return s.density * s.lift > 0.95
    ? 'Hold Jump to launch. Push to dive and pull back to flare. Gold threads show rising air.'
    : 'Push to run and lean to carve. Slide up for grip or down to drift. Tap Jump to clear a lip.'
}
export function Wayfinder({
  journal,
  onWorld,
  onTraveler,
  close,
  lab,
  onMark,
  onReturn,
  restart,
  randomize,
}: Props) {
  const inset = useSafeAreaInsets()
  const current = journal.current,
    page = currentPage(journal)
  const s = page.world
  const web = Platform.OS === 'web'
  const { width, height } = useWindowDimensions()
  const tiny = width < 360 || height < 713
  return (
    <View style={[styles.veil, { paddingTop: inset.top + 12, paddingBottom: inset.bottom + 12 }]}>
      <Pressable style={StyleSheet.absoluteFill} onPress={close} accessible={false} />
      <View style={styles.sheet}>
        <ScrollView
          bounces={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.layout, tiny && { padding: 12, gap: 9 }]}
        >
          <View style={shared.row}>
            <View>
              <Text style={styles.kicker}>UNBOUNDED</Text>
              <Text style={[shared.number, { color: color.mint }]}>
                {(s.gravity / 9.81).toFixed(2)} g · {Math.round(s.temperature)} °C
              </Text>
            </View>
            <Button title="Resume" primary onPress={close} />
          </View>
          <View style={styles.worlds}>
            {(['salt', 'wind'] as const).map((f) => (
              <Pressable
                accessibilityRole="button"
                key={f}
                accessibilityLabel={titles[f]}
                aria-pressed={current === f}
                accessibilityState={{ selected: current === f }}
                onPress={() => onWorld(journal.pages[f].world)}
                style={({ pressed }) => [
                  styles.card,
                  { backgroundColor: f === 'salt' ? '#104969' : '#105052' },
                  current === f && styles.current,
                  pressed && shared.dim,
                ]}
              >
                <Sign family={f} size={34} />
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={[styles.name, tiny && { fontSize: 17 }]}
                >
                  {titles[f]}
                </Text>
                <Text style={[shared.number, { color: current === f ? color.brass : color.muted }]}>
                  № {journal.pages[f].world.seed}
                </Text>
              </Pressable>
            ))}
          </View>
          <Destinations journal={journal} visit={onWorld} />
          <View style={styles.worlds}>
            {(Object.keys(travelers) as Attire[]).map((id) => {
              const chosen = journal.options.traveler === id
              return (
                <Pressable
                  key={id}
                  accessibilityRole="button"
                  accessibilityLabel={travelers[id]}
                  aria-pressed={chosen}
                  accessibilityState={{ selected: chosen }}
                  onPress={() => onTraveler(id)}
                  style={({ pressed }) => [
                    styles.choice,
                    chosen && styles.current,
                    pressed && shared.dim,
                  ]}
                >
                  <Crest id={id} />
                  <Text
                    style={{ color: chosen ? color.brass : color.ivory, fontSize: 13, fontWeight: '600' }}
                  >
                    {travelers[id]}
                  </Text>
                </Pressable>
              )
            })}
          </View>
          <View style={styles.actions}>
            <View style={shared.row}>
              <View style={styles.action}>
                <Button title="New seed" onPress={randomize} />
              </View>
              <View style={styles.action}>
                <Button title="Return to start" onPress={restart} />
              </View>
            </View>
            <View style={shared.row}>
              <View style={styles.action}>
                <Button title={page.mark ? 'Move mark here' : 'Mark this spot'} onPress={onMark} />
              </View>
              <View style={styles.action}>
                <Button title="Return to mark" disabled={!page.mark} onPress={onReturn} />
              </View>
            </View>
          </View>
          <View style={styles.legend}>
            <Text style={shared.note}>{fieldNote(s)}</Text>
            <Text style={shared.note}>
              Hold Surge through a gold ring to cross. Hold the world name to go somewhere new.
            </Text>
            {web && width > 370 && (
              <Text style={[shared.note, { color: color.brass }]}>
                WASD / arrows · Drag to look · Q E to tune · Space to jump · Shift to brake · F to surge ·
                N to cross · M for worlds · L for lab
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
  layout: { padding: 17, gap: 13 },
  kicker: { fontSize: 12, letterSpacing: 3.3, fontWeight: '600', color: color.brass },
  worlds: { flexDirection: 'row', gap: 10 },
  card: {
    flex: 1,
    borderWidth: 1.3,
    borderColor: color.line,
    borderRadius: 20,
    paddingVertical: 12,
    paddingHorizontal: 13,
    gap: 7,
  },
  choice: {
    flex: 1,
    borderRadius: 17,
    backgroundColor: '#143947',
    borderColor: color.line,
    borderWidth: 1.2,
    alignItems: 'center',
    paddingBottom: 9,
    paddingTop: 3,
    gap: 3,
  },
  current: { borderColor: color.brass },
  name: {
    fontFamily: Platform.select({ ios: 'Georgia', default: 'serif' }),
    color: color.ivory,
    fontSize: 21,
    marginTop: 0,
  },
  actions: { gap: 8 },
  action: { flex: 1 },
  legend: { borderTopColor: color.line, borderTopWidth: 1, paddingTop: 10, gap: 4 },
})
