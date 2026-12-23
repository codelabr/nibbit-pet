/**
 * Every kind of bubble in the scripts that are hardest to set (UX 5), over
 * stand-in frogs, for screenshots in both themes. Not in the build.
 *
 *   http://localhost:1420/src/dev/bubble.html            paper
 *   http://localhost:1420/src/dev/bubble.html?theme=dark night
 *   ...&typing=1                                       watch them type out
 */
import '../overlay.css'
import { createBubble, type Anchor } from '../care/bubble'
import { linesFor } from '../care/lines'
import { format } from '../care/text'
import { isRtl } from '../shared/i18n'

const params = new URLSearchParams(location.search)
document.documentElement.dataset.theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const style = document.createElement('style')
style.textContent = `
  body.dev-bubbles { background: var(--bg); }
  .stand-in { position: fixed; width: 72px; height: 66px; border-radius: 50% 50% 40% 40%;
    background: var(--pet-skin); border: 2px solid var(--pet-line); }
  .stand-in i { position: absolute; top: -4px; left: 0; right: 0; height: 1px; background: var(--rose); }
`
document.head.append(style)

const PX = 72
const typing = params.get('typing') === '1'

interface Spot {
  tag: string
  key: string
  kind: 'speech' | 'caption' | 'reward'
  x: number
  y: number
  params?: Record<string, number | string>
}

const w = window.innerWidth
const spots: Spot[] = [
  { tag: 'vi', key: 'move.long', kind: 'speech', x: w * 0.13, y: 260 },
  { tag: 'th', key: 'move.long', kind: 'speech', x: w * 0.38, y: 260 },
  { tag: 'ar', key: 'move.long', kind: 'speech', x: w * 0.63, y: 260 },
  { tag: 'ja', key: 'move.long', kind: 'speech', x: w * 0.88, y: 260 },
  { tag: 'vi', key: 'hover.sitting', kind: 'caption', x: w * 0.13, y: 520, params: { minutes: 52 } },
  { tag: 'ar', key: 'hover.sitting', kind: 'caption', x: w * 0.38, y: 520, params: { minutes: 52 } },
  { tag: 'vi', key: 'reward.unprompted', kind: 'reward', x: w * 0.63, y: 520 },
  // Against the top edge: flips below. Against the right edge: slides in.
  { tag: 'en', key: 'perch.long', kind: 'speech', x: w * 0.4, y: 40 },
  { tag: 'ja', key: 'snooze', kind: 'speech', x: w - 20, y: 700 },
]

for (const s of spots) {
  const frog = document.createElement('div')
  frog.className = 'stand-in'
  frog.style.left = `${s.x - PX / 2}px`
  frog.style.top = `${s.y}px`
  // The red hairline marks the head top the bubble measures from.
  frog.append(document.createElement('i'))
  document.body.append(frog)
  const anchor: Anchor = { x: s.x, y: s.y, feet: s.y + 66, flying: false }
  const bubble = createBubble({
    anchor: () => anchor,
    petPx: () => PX,
    calm: !typing,
    onBeat: () => {},
  })
  void linesFor(s.tag).then((t) => {
    const text = format(t[s.key][0], s.params ?? {}, s.tag)
    const line = { kind: s.kind, text, lang: s.tag, rtl: isRtl(s.tag) }
    if (s.kind === 'caption') bubble.caption(line)
    else bubble.say(line)
    bubble.hold(true)
  })
}
