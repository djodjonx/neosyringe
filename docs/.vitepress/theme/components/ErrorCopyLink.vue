<script setup lang="ts">
/**
 * The Copy link button of an error card: copies the URL of the page with the anchor of the entry. Icon only under 820 px
 * (the label is hidden by the style, the name stays). "Copied" shows for 1.6 s.
 */
import { onBeforeUnmount, ref } from 'vue'

const props = defineProps<{ anchor: string }>()

const COPIED_MS = 1600
const copied = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

/** The text on the clipboard: the page URL without its own hash, then the anchor of the entry. */
function link(): string {
  return `${location.href.split('#')[0]}#${props.anchor}`
}

async function write(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    // No clipboard API (an insecure page): the same fallback as the copy button of a code block.
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    document.execCommand('copy')
    area.remove()
  }
}

async function copy(): Promise<void> {
  await write(link())
  copied.value = true
  clearTimeout(timer)
  timer = setTimeout(() => (copied.value = false), COPIED_MS)
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <button type="button" class="neo-copy-link" :data-copied="copied" aria-label="Copy link" @click="copy">
    <svg class="neo-copy-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path v-if="copied" d="M20 6 9 17l-5-5" />
      <path v-else d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5" />
    </svg>
    <span class="neo-copy-label">{{ copied ? 'Copied' : 'Copy link' }}</span>
  </button>
  <span class="neo-copy-status" role="status" aria-live="polite">{{ copied ? 'Link copied' : '' }}</span>
</template>
