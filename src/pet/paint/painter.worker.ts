import { paint, texels } from './catalog.ts'
import type { Job } from './painter.ts'

/** Paints one picture at a time, off the thread the pond moves on. */
const scope = self as unknown as { onmessage: (e: MessageEvent<Job>) => void; postMessage: (m: unknown, t: Transferable[]) => void }
scope.onmessage = ({ data }) => {
  const { w, h } = texels(data.name, data.scale)
  const canvas = new OffscreenCanvas(w, h)
  paint(canvas.getContext('2d')!, data.name, data.variant, data.scale)
  const image = canvas.transferToImageBitmap()
  scope.postMessage({ id: data.id, image }, [image])
}
