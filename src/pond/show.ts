import './show.css'
import { couples, type Day, people } from './lives'
import type { Weather } from './weather'

/**
 * The pond with everything on it at once, to try things out on: all five
 * children, both boats, the kites, every guest, and a panel to change the hour,
 * the season, the weather and how old the pond is. A pond of its own, made up
 * by `sample.ts`: nobody's data is read, and nothing is kept.
 *
 * `npm run build:show`, or `pond.html?show=1` while developing. It is not in
 * the app people get: `showcase.ts` says no there, and all of this falls away.
 */

const YEAR = 365.25 * 864e5

/** Who is by the pond, and the days they are as old as on. */
export interface Cast {
  day: Day
  when: number
  pairWhen: number
}

export interface ShowDeps {
  /** The hour has been changed. */
  retime: () => void
  children: () => void
  pair: () => void
  boats: () => void
  egrets: () => void
  throwStone: () => void
  river: () => void
  history: () => void
  grow: () => void
  fps: () => number
}

export interface Show {
  clock: () => Date
  weather: Weather
  /** Everybody, whatever day it is; null: whoever would be there. */
  cast: (seed: number, born: string) => Cast | null
  panel: (d: ShowDeps) => void
}

const SEASONS = { xuan: ['Xuân', '03-20'], he: ['Hè', '07-12'], thu: ['Thu', '10-08'], dong: ['Đông', '12-24'] } as const
const WEATHERS: Record<string, [string, Weather]> = {
  nang: ['Gió nhẹ', { wind: 'breezy', dir: 1, rain: null, frost: false }],
  lang: ['Lặng gió', { wind: 'calm', dir: 1, rain: null, frost: false }],
  gio: ['Gió to', { wind: 'gusty', dir: 1, rain: null, frost: false }],
  mua: ['Mưa', { wind: 'breezy', dir: 1, rain: { from: 0, to: 24 }, frost: false }],
  suong: ['Sương giá', { wind: 'calm', dir: 1, rain: null, frost: true }],
}
const AGES = [0, 1, 2, 4, 7, 10, 15, 20]
const HOURS: [string, number][] = [['Bình minh', 6], ['Sáng', 9], ['Chiều', 16.25], ['Tối', 19.5], ['Khuya', 23]]

/** What the page's address says when nothing has been chosen yet: as much as there can be. */
export function showQuery(q: URLSearchParams): URLSearchParams {
  const has = new URLSearchParams(q)
  const fill = (k: string, v: string) => has.has(k) || has.set(k, v)
  fill('show', '1')
  fill('season', 'he')
  fill('today', `${new Date().getFullYear()}-${(SEASONS[has.get('season') as keyof typeof SEASONS] ?? SEASONS.he)[1]}`)
  fill('years', '7')
  fill('at', '16.25')
  const at = Number(has.get('at'))
  has.set('hour', `${Math.floor(at)}:${String(Math.round((at % 1) * 60)).padStart(2, '0')}`)
  fill('sky', 'nang')
  fill('all', '1')
  fill('jobs', 'guests')
  fill('ticket', '3600')
  fill('best', '24')
  fill('rounds', '3')
  return has
}

export function createShow(q: URLSearchParams): Show {
  let hour = Number(q.get('at'))
  const today = q.get('today')!
  const go = (over: Record<string, string>) => {
    const next = new URLSearchParams(q)
    next.set('at', String(hour))
    next.delete('hour')
    if (over.season) next.delete('today')
    if (!over.jobs) next.set('jobs', 'guests')
    for (const [k, v] of Object.entries(over)) next.set(k, v)
    location.search = next.toString()
  }
  return {
    clock: () => {
      const d = new Date(`${today}T00:00:00`)
      d.setMinutes(Math.round(hour * 60))
      return d
    },
    weather: WEATHERS[q.get('sky')!]?.[1] ?? WEATHERS.nang[1],
    cast(seed, born) {
      if (q.get('all') !== '1') return null
      // The children of the pond's first year, and the first of the couples when they had just met.
      const when = Date.parse(born) + YEAR
      const [first] = couples(seed, born)
      const five = people(seed, born, new Date(when).toISOString().slice(0, 10)).slice(0, 5)
      return { day: { children: five, couple: first ?? null, boats: 2 }, when, pairWhen: (first?.since ?? when) + YEAR }
    },
    panel(d) {
      const box = document.createElement('div')
      box.className = 'show'
      const row = (label: string) => {
        const el = document.createElement('div')
        el.className = 'show-row'
        const name = document.createElement('span')
        name.textContent = label
        el.append(name)
        box.append(el)
        return el
      }
      const button = (to: HTMLElement, text: string, on: boolean, act: () => void) => {
        const b = document.createElement('button')
        b.type = 'button'
        b.textContent = text
        b.classList.toggle('is-on', on)
        b.addEventListener('click', () => {
          act()
          // Space and Enter belong to the pond again.
          b.blur()
        })
        to.append(b)
        return b
      }
      const head = document.createElement('button')
      head.type = 'button'
      head.className = 'show-head'
      head.addEventListener('click', () => {
        // The end of a drag is a click too.
        if (!dragged) {
          box.classList.toggle('is-shut')
          remember()
          keep()
        }
        head.blur()
      })
      box.append(head)

      // ── Taken by its edge or by its title, it goes where it is wanted, and is there again after a change of year ──
      const KEY = 'nib-show-panel'
      const place = { x: 12, y: 12 }
      let dragged = false
      let from: { px: number; py: number; x: number; y: number } | null = null
      const keep = () => {
        // All of it on the screen, as far as it goes on it; the title always.
        const { offsetWidth: w, offsetHeight: h } = box
        const x = Math.max(0, Math.min(innerWidth - w, place.x))
        const y = Math.max(0, Math.min(innerHeight - h, place.y))
        box.style.left = `${x}px`
        box.style.top = `${y}px`
      }
      const remember = () => {
        try {
          sessionStorage.setItem(KEY, JSON.stringify({ ...place, shut: box.classList.contains('is-shut') }))
        } catch {
          // It starts in its corner again.
        }
      }
      try {
        const was = JSON.parse(sessionStorage.getItem(KEY) ?? 'null')
        if (was && Number.isFinite(was.x) && Number.isFinite(was.y)) {
          Object.assign(place, { x: was.x, y: was.y })
          box.classList.toggle('is-shut', was.shut === true)
        }
      } catch {
        // As above.
      }
      box.addEventListener('pointerdown', (e) => {
        const on = e.target as HTMLElement
        dragged = false
        if (e.button || (on !== head && on.closest('button, input'))) return
        from = { px: e.clientX, py: e.clientY, x: box.offsetLeft, y: box.offsetTop }
      })
      window.addEventListener('pointermove', (e) => {
        if (!from) return
        const [dx, dy] = [e.clientX - from.px, e.clientY - from.py]
        if (!dragged && Math.hypot(dx, dy) < 4) return
        if (!dragged) {
          dragged = true
          box.setPointerCapture(e.pointerId)
          box.classList.add('is-held')
        }
        Object.assign(place, { x: from.x + dx, y: from.y + dy })
        keep()
      })
      const drop = () => {
        if (!from) return
        from = null
        box.classList.remove('is-held')
        if (!dragged) return
        Object.assign(place, { x: box.offsetLeft, y: box.offsetTop })
        remember()
      }
      window.addEventListener('pointerup', drop)
      window.addEventListener('pointercancel', drop)
      window.addEventListener('resize', keep)
      const clockText = () => `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.floor((hour % 1) * 60)).padStart(2, '0')}`
      const title = () => {
        head.textContent = `Chạy thử · ${clockText()} · ${d.fps()} fps`
      }

      const hours = row('Giờ')
      const slider = document.createElement('input')
      slider.type = 'range'
      slider.min = '0'
      slider.max = '23.75'
      slider.step = '0.25'
      slider.value = String(hour)
      const at = (h: number) => {
        hour = h
        slider.value = String(h)
        title()
        d.retime()
      }
      slider.addEventListener('input', () => {
        hour = Number(slider.value)
        title()
      })
      // The far bank is lived through again for another hour: once, when it is let go.
      slider.addEventListener('change', () => {
        at(Number(slider.value))
        slider.blur()
      })
      for (const [name, h] of HOURS) button(hours, name, false, () => at(h))
      hours.append(slider)

      const ages = row('Tuổi ao')
      for (const y of AGES) button(ages, y ? `${y} năm` : 'Mới', q.get('years') === String(y), () => go({ years: String(y) }))
      const seasons = row('Mùa')
      for (const [k, [name]] of Object.entries(SEASONS)) button(seasons, name, q.get('season') === k, () => go({ season: k }))
      const skies = row('Trời')
      for (const [k, [name]] of Object.entries(WEATHERS)) button(skies, name, q.get('sky') === k, () => go({ sky: k }))
      const who = row('Người')
      button(who, 'Đông đủ', q.get('all') === '1', () => go({ all: '1' }))
      button(who, 'Đúng theo tuổi ao', q.get('all') !== '1', () => go({ all: '0' }))
      button(who, 'Hôm khác', false, () => {
        const next = new Date(Date.parse(today) + 864e5)
        go({ all: '0', today: next.toISOString().slice(0, 10) })
      })
      const call = row('Gọi ra')
      button(call, 'Lũ trẻ', false, () => {
        if (hour < 7 || hour > 17.5) at(9)
        d.children()
      })
      button(call, 'Đôi lứa', false, () => {
        if (hour < 19.5 || hour > 22) at(19.5)
        d.pair()
      })
      button(call, 'Đàn cò', false, () => {
        if (hour < 7 || hour > 16) at(9)
        d.egrets()
      })
      button(call, 'Thuyền đổi chỗ', false, d.boats)
      const more = row('Thử')
      button(more, 'Ném thia lia', false, d.throwStone)
      button(more, 'Nhảy lá', false, d.river)
      button(more, 'Xem lại các năm', false, d.history)
      button(more, 'Hoa lớn thêm', false, d.grow)
      button(more, 'Gieo hạt Tết', false, () => go({ jobs: 'tet' }))
      button(more, 'Sang năm mới', false, () => go({ jobs: 'rewind,recede' }))

      title()
      window.setInterval(title, 1000)
      document.body.append(box)
      keep()
    },
  }
}
