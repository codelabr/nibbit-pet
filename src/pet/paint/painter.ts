import { paint, type SpriteName, texels } from './catalog.ts'

/**
 * Has pictures painted, off the main thread where that can be done. A picture
 * takes a few milliseconds and the first ones ten times that, which is a
 * dropped frame on the thread the frog moves on.
 *
 * The worker is let go when it has had nothing to do for a while: the corner
 * needs its dozen pictures once, and is then up for the rest of the day.
 */
export interface Job {
  id: number
  name: SpriteName
  variant: number
  scale: number
}

export interface Painter {
  /** `done` gets the picture, with its top left corner at the image's. Never at once. */
  order: (job: Omit<Job, 'id'>, done: (image: CanvasImageSource) => void) => void
  /** Orders not yet back. */
  readonly waiting: number
  dispose: () => void
}

const IDLE_MS = 8000

export function createPainter(): Painter {
  const jobs = new Map<number, { job: Job; done: (image: CanvasImageSource) => void }>()
  let next = 1
  let worker: Worker | null = null
  let alone = typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined'
  let idle: ReturnType<typeof setTimeout> | undefined
  let turn: ReturnType<typeof setTimeout> | undefined
  let gone = false

  function rest() {
    clearTimeout(idle)
    idle = setTimeout(() => {
      worker?.terminate()
      worker = null
    }, IDLE_MS)
  }

  /** No worker, or one that would not paint: here, one picture between two frames. */
  function here() {
    if (turn !== undefined || gone) return
    turn = setTimeout(() => {
      turn = undefined
      const first = jobs.values().next().value
      if (!first || gone) return
      const { job, done } = first
      jobs.delete(job.id)
      const { w, h } = texels(job.name, job.scale)
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const c = canvas.getContext('2d')
      if (c) paint(c, job.name, job.variant, job.scale)
      done(canvas)
      here()
    }, 0)
  }

  function giveUp(why: unknown) {
    if (alone) return
    console.warn('[paint] no worker, painting here:', why)
    alone = true
    worker?.terminate()
    worker = null
    here()
  }

  function staff(): Worker | null {
    if (worker || alone) return worker
    try {
      worker = new Worker(new URL('./painter.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }: MessageEvent<{ id: number; image: ImageBitmap }>) => {
        const hit = jobs.get(data.id)
        jobs.delete(data.id)
        hit?.done(data.image)
        data.image.close()
        if (!jobs.size) rest()
      }
      worker.onerror = (e) => {
        e.preventDefault()
        giveUp(e.message)
      }
    } catch (cause) {
      giveUp(cause)
    }
    return worker
  }

  return {
    order(job, done) {
      const full: Job = { ...job, id: next }
      next += 1
      jobs.set(full.id, { job: full, done })
      clearTimeout(idle)
      const w = staff()
      if (w) w.postMessage(full)
      else here()
    },
    get waiting() {
      return jobs.size
    },
    dispose() {
      gone = true
      clearTimeout(idle)
      clearTimeout(turn)
      worker?.terminate()
      worker = null
      jobs.clear()
    },
  }
}
