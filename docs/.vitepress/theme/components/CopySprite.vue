<script setup lang="ts">
/**
 * The copy glyph of the comp (`#i-copy`), drawn once per page. The copy controls of the home point at it with `<use>`; the
 * copy button of a code block draws the same shapes as a CSS mask (styles/code-panels.css).
 */
</script>

<template>
  <svg width="0" height="0" style="position: absolute" aria-hidden="true" focusable="false">
    <symbol id="i-copy" viewBox="0 0 24 24">
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" />
    </symbol>
  </svg>
</template>
