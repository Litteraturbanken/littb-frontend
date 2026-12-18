import { onBeforeUnmount, onMounted, ref, watch, type Ref } from "vue"

/**
 * Tracks an element's border-box layout height, which CSS transforms do not
 * change. Null until measured on the client or while there is no element.
 */
export function useElementLayoutHeight(target: Ref<HTMLElement | null>): Ref<number | null> {
  const height = ref<number | null>(null)
  let observer: ResizeObserver | undefined
  let stopWatch: (() => void) | undefined

  onMounted(() => {
    observer = new ResizeObserver(([entry]) => {
      if (!entry) return
      height.value = entry.borderBoxSize?.[0]?.blockSize
        ?? (entry.target as HTMLElement).offsetHeight
    })
    stopWatch = watch(target, (element, previous) => {
      if (previous) observer?.unobserve(previous)
      if (element) observer?.observe(element)
      else height.value = null
    }, { immediate: true, flush: "post" })
  })

  onBeforeUnmount(() => {
    stopWatch?.()
    observer?.disconnect()
  })

  return height
}
