/**
 * What is waiting when the pond opens (architecture §10, "Một hàng việc khi
 * mở ao"), played one at a time in a fixed order: the year's rewind, the old
 * year receding to the far bank, the closing line, the month's seeds, the
 * lunar new year's envelope, the heron's lap, the new guests. Somebody back
 * after a month away gets each in turn, never two on top of each other.
 *
 * A job starts when the one before calls `done()`. Esc skips the job that is
 * running, not the queue: skipping the rewind still lets them sow the seeds.
 */

export interface Snapshot {
  pond: {
    pendingPlant: { month: string; seeds: number } | null
    pendingTet: number | null
    guests: { id: number; kind: string; seen: boolean }[]
  }
  today: string
  rewind?: { year: number; from: string; to: string }
  recede?: number
  heronBack?: number
  newGuests: number[]
}

export type Job =
  | { kind: 'rewind'; year: number; from: string; to: string }
  | { kind: 'recede'; year: number }
  | { kind: 'say'; key: 'newyear.end' }
  | { kind: 'sow'; month: string; seeds: number }
  | { kind: 'envelope'; year: number }
  | { kind: 'heron'; years: number }
  | { kind: 'guests'; ids: number[] }

export function jobsOf(s: Snapshot): Job[] {
  const jobs: Job[] = []
  if (s.rewind) jobs.push({ kind: 'rewind', ...s.rewind })
  if (s.recede !== undefined) jobs.push({ kind: 'recede', year: s.recede })
  if (s.rewind || s.recede !== undefined) jobs.push({ kind: 'say', key: 'newyear.end' })
  if (s.pond.pendingPlant) jobs.push({ kind: 'sow', ...s.pond.pendingPlant })
  if (s.pond.pendingTet !== null && s.pond.pendingTet !== undefined) jobs.push({ kind: 'envelope', year: s.pond.pendingTet })
  if (s.heronBack !== undefined) jobs.push({ kind: 'heron', years: s.heronBack })
  if (s.newGuests.length) jobs.push({ kind: 'guests', ids: s.newGuests })
  return jobs
}

/**
 * Plays jobs through `run`, which is handed the job and a `done` to call when
 * it is over, and returns a way to cut it short. A `done` from a job that has
 * already been skipped is ignored: a rewind that finishes a beat after Esc
 * must not start the job after next.
 */
export class Queue {
  private i = -1
  private cancel: (() => void) | null = null
  private readonly jobs: Job[]
  private readonly run: (job: Job, done: () => void) => (() => void) | void

  constructor(jobs: Job[], run: (job: Job, done: () => void) => (() => void) | void) {
    this.jobs = jobs
    this.run = run
  }

  get current(): Job | null {
    return this.jobs[this.i] ?? null
  }

  get finished() {
    return this.i >= this.jobs.length
  }

  start() {
    if (this.i < 0) this.next()
  }

  /** Esc: the running job ends here, and the next one starts. */
  skip() {
    if (this.i < 0 || this.finished) return false
    this.cancel?.()
    this.next()
    return true
  }

  private next() {
    this.i += 1
    this.cancel = null
    const job = this.jobs[this.i]
    if (!job) return
    const mine = this.i
    const stop = this.run(job, () => {
      if (this.i === mine) this.next()
    })
    if (this.i === mine) this.cancel = stop ?? null
  }
}
