<script setup lang="ts">
import type { components } from "~/lib/api/generated/lbapi"
import { formatSwedishCount } from "#shared/utils/format-count"
import { isExactWorkSearchHit, readerTargetUnavailableMessage } from "~/lib/reader-target"

type WorkSearchHit = components["schemas"]["WorkSearchHit"]

const props = withDefaults(defineProps<{
  activeHit: WorkSearchHit | null
  closeHref: string
  currentPageName: string | null
  failed: boolean
  expired?: boolean
  interactive?: boolean
  loading: boolean
  nextHref: string | null
  nextHit: WorkSearchHit | null
  previousHref: string | null
  previousHit: WorkSearchHit | null
  returnHref: string | null
  totalHits: number | null
}>(), { interactive: true })

const emit = defineEmits<{
  close: []
  navigate: [index: number]
  restart: []
}>()

const gotoOpen = ref(false)
const gotoOrdinal = ref("")
const gotoInput = ref<HTMLInputElement | null>(null)
const canNavigate = computed(() => (
  props.interactive && !props.loading && !props.failed && !props.expired &&
  props.activeHit !== null && props.totalHits !== null
))

function toggleGoto(): void {
  gotoOpen.value = !gotoOpen.value
  if (gotoOpen.value) void nextTick(() => gotoInput.value?.focus())
}

function submitGoto(): void {
  if (!/^[1-9]\d*$/.test(gotoOrdinal.value)) {
    gotoInput.value?.focus()
    return
  }
  emit("navigate", Number(gotoOrdinal.value) - 1)
}

function navigateCached(event: MouseEvent, index: number): void {
  if (
    event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey ||
    event.metaKey || event.shiftKey
  ) return
  event.preventDefault()
  emit("navigate", index)
}

function closeNavigation(event: MouseEvent): void {
  if (!props.interactive) return
  event.preventDefault()
  emit("close")
}
</script>

<template>
  <div>
    <i class="spinner_search fa fa-spinner fa-pulse" :class="{ searching: loading }" aria-hidden="true" />
    <nav id="search_nav" class="active" aria-label="Sökträffsnavigering">
      <div v-if="totalHits !== null" class="text">
        <div><span class="num">{{ formatSwedishCount(totalHits) }}</span> {{ totalHits === 1 ? "sökträff" : "sökträffar" }}</div>
        <div v-if="activeHit && isExactWorkSearchHit(activeHit)">Träff <span>{{ formatSwedishCount(activeHit.index + 1) }}</span>, sida {{ currentPageName }}</div>
        <div v-else-if="activeHit">Träff <span>{{ formatSwedishCount(activeHit.index + 1) }}</span></div>
      </div>
      <p v-if="failed" class="text">Sökträffen kunde inte hämtas.</p>
      <p v-if="expired" class="text">Sökresultatet har gått ut. Starta om sökningen för att använda den aktuella textsamlingen.</p>
      <p v-if="activeHit && !isExactWorkSearchHit(activeHit)" class="text">{{ readerTargetUnavailableMessage }}</p>
      <ul class="ctrls">
        <li v-if="expired"><button type="button" class="reader-action-button" :disabled="!interactive" @click="emit('restart')">Starta om sökningen</button></li>
        <li class="arrows">
          <a
            v-if="previousHit && previousHref && !expired"
            rel="prev"
            :href="previousHref"
            aria-label="Föregående sökträff"
            @click="navigateCached($event, previousHit.index)"
          ><span class="submit btn navicon navicon-visual left" aria-hidden="true"><i class="fa fa-angle-left" /></span></a>
          <button v-else class="submit btn navicon left" disabled aria-hidden="true" tabindex="-1"><i class="fa fa-angle-left" /></button>{{ " " }}
          <a
            v-if="nextHit && nextHref && !expired"
            rel="next"
            :href="nextHref"
            aria-label="Nästa sökträff"
            @click="navigateCached($event, nextHit.index)"
          ><span class="submit btn navicon navicon-visual" aria-hidden="true"><i class="fa fa-angle-right" /></span></a>
          <button v-else class="submit btn navicon" disabled aria-hidden="true" tabindex="-1"><i class="fa fa-angle-right" /></button>
        </li>
        <li v-if="canNavigate"><button type="button" class="reader-action-button" @click="emit('navigate', 0)">Gå till första träffen</button></li>
        <li v-if="canNavigate"><button
          type="button"
          class="reader-action-button"
          @click="emit('navigate', Math.max((totalHits ?? 1) - 1, 0))"
        >Gå till sista träffen</button></li>
        <li v-if="canNavigate" :class="{ open: gotoOpen }">
          <button type="button" class="reader-action-button" @click="toggleGoto">Gå direkt till träff . . .</button>
          <form v-show="gotoOpen" @submit.prevent="submitGoto">
            <input
              ref="gotoInput"
              v-model="gotoOrdinal"
              class="border border-gray-300"
              type="text"
              aria-label="Träffnummer"
            >
            <button type="submit" class="direct-hit-submit" aria-label="Gå till träff"><i class="fa fa-angle-double-right" aria-hidden="true" /></button>
          </form>
        </li>
        <li><a :href="closeHref" @click="closeNavigation">Stäng träffvisningen</a></li>
        <li v-if="returnHref"><NuxtLink :to="returnHref">Tillbaka till sökningen</NuxtLink></li>
      </ul>
    </nav>
  </div>
</template>
