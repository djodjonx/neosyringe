<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { renderDiagram } from '../mermaid-themes'

// Replaces the component of vitepress-plugin-mermaid (same name, same props): the plugin only swaps Mermaid's own
// 'dark' theme, this one renders with the token sets of mermaid-themes.ts, light or dark.
const props = withDefaults(defineProps<{ graph: string; id: string; class?: string }>(), { class: 'mermaid' })

const svg = ref('')
let observer: MutationObserver | undefined
let alive = true

async function draw(): Promise<void> {
  const { default: mermaid } = await import('mermaid')
  const code = await renderDiagram(mermaid, props.id, decodeURIComponent(props.graph), document.documentElement)
  // v-html does not re-render when Mermaid removed its own node: a changing hidden span forces it.
  if (alive) svg.value = `${code}<span hidden>${Math.random().toString(36).slice(2)}</span>`
}

onMounted(async () => {
  // The appearance toggle changes the class of the root element: draw again with the other set.
  observer = new MutationObserver(() => void draw())
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  await draw()
})

onUnmounted(() => {
  alive = false
  observer?.disconnect()
})
</script>

<template>
  <div :class="props.class" v-html="svg"></div>
</template>
