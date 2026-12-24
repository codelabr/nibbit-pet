/**
 * Redraws a page by changing only what is different.
 *
 * The settings form is written out whole on every change, which keeps it
 * honest, but putting that in with `innerHTML` threw every control away each
 * time — and a redraw can land between a press and its release (coming back to
 * the window asks for the week's counts again). The button that was pressed was
 * then not the one let go of, and the click was lost. Kept elements also keep
 * the keyboard's place, and let a switch slide instead of jumping.
 *
 * Children are matched by `data-k` where they have one, and otherwise by the
 * next unnamed child of the same kind.
 */
export function morph(root: Element, html: string) {
  const next = document.createElement('template')
  next.innerHTML = html
  children(root, next.content)
}

const nameOf = (n: Node) => (n instanceof Element ? n.getAttribute('data-k') : null)

function children(old: Node, next: Node) {
  const named = new Map<string, Node>()
  const plain: Node[] = []
  /** Not in the new page. */
  const gone: Node[] = []
  for (const n of [...old.childNodes]) {
    const k = nameOf(n)
    if (k !== null) named.set(k, n)
    else plain.push(n)
  }
  let at: ChildNode | null = old.firstChild
  for (const want of [...next.childNodes]) {
    const k = nameOf(want)
    let have: Node | undefined
    if (k !== null) {
      have = named.get(k)
      if (have && have.nodeName !== want.nodeName) have = undefined
      else named.delete(k)
    } else {
      const i = plain.findIndex((n) => n.nodeName === want.nodeName)
      if (i >= 0) {
        have = plain[i]
        gone.push(...plain.splice(0, i + 1).slice(0, -1))
      }
    }
    if (!have) {
      old.insertBefore(want, at)
      continue
    }
    if (have === at) at = at.nextSibling
    else old.insertBefore(have, at)
    same(have, want)
  }
  for (const n of [...gone, ...plain, ...named.values()]) {
    if (n === at) at = at.nextSibling
    n.parentNode?.removeChild(n)
  }
}

function same(have: Node, want: Node) {
  if (!(have instanceof Element) || !(want instanceof Element)) {
    if (have.nodeValue !== want.nodeValue) have.nodeValue = want.nodeValue
    return
  }
  for (const { name } of [...have.attributes]) if (!want.hasAttribute(name)) have.removeAttribute(name)
  for (const { name, value } of [...want.attributes])
    if (have.getAttribute(name) !== value) have.setAttribute(name, value)
  // The attribute is only where a box starts; what it shows is the property.
  if (have instanceof HTMLInputElement) have.checked = want.hasAttribute('checked')
  children(have, want)
}
