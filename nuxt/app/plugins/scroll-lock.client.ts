// Modal scroll lock shared by every modal: the legacy `body.modal-open` class
// (quick search, reader route modals) and the headless dialogs' inline
// `overflow: hidden` on <html>. The overflow itself lives in
// assets/styles/_scroll-lock.scss; this keeps the background still while it
// applies. Hiding the scrollbars widens the viewport, which would otherwise
// shift the layout and clamp a background scrolled to its right/bottom edge.

type FreeViewport = {
  x: number
  y: number
  width: number
  height: number
  gutter: number
}

export default defineNuxtPlugin({
  name: "scroll-lock",
  setup() {
    const root = document.documentElement
    const body = document.body
    const lockRequested = () => body.classList.contains("modal-open") || root.style.overflow === "hidden"
    const measure = (): FreeViewport => ({
      x: scrollX,
      y: scrollY,
      width: innerWidth,
      height: innerHeight,
      gutter: Math.max(0, innerWidth - root.clientWidth)
    })

    // Keeps the scroll range of the unlocked viewport, so the clamped edge
    // offsets stay reachable once the scrollbars are gone.
    const spacer = document.createElement("div")
    spacer.setAttribute("aria-hidden", "true")
    spacer.dataset.scrollLockSpacer = ""
    spacer.style.cssText = "position: absolute; width: 1px; height: 1px; visibility: hidden; pointer-events: none"
    const gutterStyle = document.createElement("style")
    gutterStyle.dataset.scrollLock = ""
    document.head.append(gutterStyle)

    let locked = false
    let free = lockRequested() ? null : measure()
    const remember = () => {
      if (!locked && !lockRequested()) free = measure()
    }

    // The lock may already have forced a layout (headless UI measures its own
    // scrollbar padding), clamping the offsets: restore only such a clamp.
    const restored = (current: number, previous: number, max: number) => (
      current < previous && current >= max - 1 ? previous : current
    )

    const lock = () => {
      root.dataset.scrollLock = ""
      if (!free) return
      const x = restored(scrollX, free.x, root.scrollWidth - root.clientWidth)
      const y = restored(scrollY, free.y, root.scrollHeight - root.clientHeight)
      // Absolutely positioned against the initial containing block: <html> is static.
      spacer.style.left = `${x + free.width - 1}px`
      spacer.style.top = `${y + free.height - 1}px`
      root.append(spacer)
      gutterStyle.textContent = `html[data-scroll-lock] { padding-right: ${free.gutter}px !important; }`
      if (x !== scrollX || y !== scrollY) scrollTo({ left: x, top: y, behavior: "instant" })
    }

    // Chrome clamps against the scrollbar-less viewport before it brings the
    // scrollbars back, so put the locked offsets back if that happened.
    const unlock = () => {
      const x = scrollX
      const y = scrollY
      delete root.dataset.scrollLock
      gutterStyle.textContent = ""
      spacer.remove()
      if (x !== scrollX || y !== scrollY) scrollTo({ left: x, top: y, behavior: "instant" })
    }

    const sync = () => {
      const requested = lockRequested()
      if (requested === locked) return
      locked = requested
      if (requested) lock()
      else unlock()
    }

    const observer = new MutationObserver(sync)
    observer.observe(root, { attributes: true, attributeFilter: ["style"] })
    observer.observe(body, { attributes: true, attributeFilter: ["class"] })
    addEventListener("scroll", remember, { passive: true })
    addEventListener("resize", remember, { passive: true })
    // Late content can add or remove a scrollbar without a scroll or resize event.
    new ResizeObserver(remember).observe(root)
    sync()
  }
})
