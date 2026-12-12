<script setup lang="ts">
/** The icons of the home controls: copy, check, arrow, chevron, error. Drawn here, never by a page; always next to a name or a label. The copy glyph is the `#i-copy` symbol of CopySprite.vue. */
defineProps<{ name: 'copy' | 'check' | 'arrow' | 'chev' | 'x' }>()
</script>

<template>
  <svg class="home-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <use v-if="name === 'copy'" href="#i-copy" />
    <path v-else-if="name === 'check'" d="M5 12.5l4.5 4.5L19 7.5" />
    <path v-else-if="name === 'arrow'" d="M5 12h14M13 6l6 6-6 6" />
    <path v-else-if="name === 'chev'" d="M9 6l6 6-6 6" />
    <template v-else>
      <circle cx="12" cy="12" r="9" />
      <path d="M9 9l6 6M15 9l-6 6" />
    </template>
  </svg>
</template>
