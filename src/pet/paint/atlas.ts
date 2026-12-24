/**
 * Where each picture goes on a page: rows of about the same height, filled
 * left to right. Pictures come one at a time, as a pond needs them, and none
 * is ever moved once it is down.
 */
export class Shelves {
  private rows: { y: number; h: number; x: number }[] = []
  private bottom = 0
  readonly w: number
  readonly h: number
  /** Kept free between two pictures, so that a small copy of one has none of the next in it. */
  readonly gap: number

  constructor(w: number, h: number, gap = 8) {
    this.w = w
    this.h = h
    this.gap = gap
  }

  /** The top left corner of a free place `w` by `h`, or null when the page is full. */
  place(w: number, h: number): { x: number; y: number } | null {
    const wide = w + this.gap
    const tall = h + this.gap
    if (w > this.w || h > this.h) return null
    // The row it wastes least of; a row half empty above it is a row wasted.
    let best: { y: number; h: number; x: number } | null = null
    for (const row of this.rows)
      if (row.h >= tall && row.h <= tall * 1.35 + 4 && row.x + w <= this.w && (!best || row.h < best.h)) best = row
    if (!best && this.bottom + h <= this.h) {
      best = { y: this.bottom, h: tall, x: 0 }
      this.rows.push(best)
      this.bottom += tall
    }
    // No room for a new row: any row that will take it.
    if (!best) best = this.rows.find((row) => row.h >= tall && row.x + w <= this.w) ?? null
    if (!best) return null
    const at = { x: best.x, y: best.y }
    best.x += wide
    return at
  }

  /** Share of the page in use, 0..1. */
  used(): number {
    return this.rows.reduce((sum, row) => sum + Math.min(row.x, this.w) * row.h, 0) / (this.w * this.h)
  }
}
