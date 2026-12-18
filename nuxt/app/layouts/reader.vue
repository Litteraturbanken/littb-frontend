<script setup lang="ts">
// The reader's base styles stay in the document after Back or a link leaves
// the reader; this class confines them to the pages using this layout.
useHead({ htmlAttrs: { class: "lb-reader-layout" } })
</script>

<template>
  <SiteShell><slot /></SiteShell>
</template>

<style lang="scss">
@use "sass:meta";

// reader-base.scss repeats the base rules of styles.scss. Loaded after it,
// those copies would outrank every page's own overrides of them for the rest
// of the visit. :where() adds no specificity, so inside the reader the rules
// compete exactly as before.
:where(html.lb-reader-layout) {
    @include meta.load-css("~/assets/styles/reader-base");
}

// The root element cannot be nested under itself.
:root:where(.lb-reader-layout) {
    --primary-color: #7A1400;
}

html:where(.lb-reader-layout) {
    font-size : 16px;
    height: 100%;
}

@media only screen and (min-width: 2000px) {
    html:where(.lb-reader-layout) {
        background-size : cover !important;
    }
}
</style>
