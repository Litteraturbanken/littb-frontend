<script setup lang="ts">
import type { NuxtError } from "#app"
import ordinaryBackground from "~/assets/img/forf2_bkg.jpg"

const props = defineProps<{ error: NuxtError }>()
const isNotFound = computed(() => props.error.statusCode === 404)
const heading = computed(() => isNotFound.value ? "Sidan kan inte hittas" : "Ett fel inträffade")

useSeoMeta({
  title: computed(() => `${heading.value} | Litteraturbanken`)
})

// Without a page class the shell keeps its white logo, which disappears on the
// plain background. Dress errors like the author pages' own not-found state.
useHead({
  htmlAttrs: { style: `background: url('${ordinaryBackground}') no-repeat;` },
  bodyAttrs: { class: "focus page-authorInfo page-error ready" }
})
</script>

<template>
  <NuxtLayout name="default">
    <div class="error-page" data-error-page>
      <h1>{{ heading }}</h1>
      <template v-if="isNotFound">
        <p>Du har angett en adress som inte finns på Litteraturbanken.</p>
        <p>
          Använd webbläsarens bakåtknapp för att komma tillbaka till
          sidan du var på innan, eller klicka på någon av
          länkarna till vänster.
        </p>
      </template>
      <p v-else>Ett fel inträffade. Vänligen försök igen senare.</p>
      <p><NuxtLink to="/" no-prefetch>Till startsidan</NuxtLink></p>
    </div>
  </NuxtLayout>
</template>

<style scoped>
.error-page h1 {
  margin: 0 0 1em;
  font-size: 1.6em;
  font-weight: normal;
}

.error-page p + p:last-child {
  margin-top: 1em;
}
</style>
