<script setup lang="ts">
/**
 * The facing panel of DESIGN.md: "Your code" (headed `container.ts`) beside "Build output" (headed `excerpt`), the lines that belong together marked as pairs.
 * The two panes are slots (a `<<<` include and a fenced block, so they get the code block of the site). A pair is a range of
 * lines in each pane, 1-based: the first line of a range gets the marker, every line gets `data-pair`. Pressing a legend
 * button, or pointing at a paired line, lights the lines of the pair in both panes.
 */
import { onMounted, ref, watch } from 'vue'

interface Pair {
  label: string
  code: [number, number]
  output: [number, number]
}

const props = defineProps<{ pairs: Pair[] }>()

const root = ref<HTMLElement | null>(null)
// Pair 1 is lit at rest, with its legend button pressed (the comp).
const pressed = ref<number | null>(1)
const pointed = ref<number | null>(null)

function lines(pane: 'code' | 'output'): HTMLElement[] {
  return [...(root.value?.querySelectorAll<HTMLElement>(`.facing-pane[data-pane="${pane}"] .line`) ?? [])]
}

/** Numbers the lines of each pair, in both panes. */
function mark(): void {
  for (const pane of ['code', 'output'] as const) {
    const all = lines(pane)
    props.pairs.forEach((pair, index) => {
      const [from, to] = pair[pane]
      for (let line = from; line <= to; line++) {
        const el = all[line - 1]
        if (!el) continue
        el.dataset.pair = String(index + 1)
        if (line === from) el.dataset.pairFirst = ''
      }
    })
  }
}

/** Lights the lines of the pair that is pointed at, or else the one that is pressed. */
function light(): void {
  const on = pointed.value ?? pressed.value
  for (const el of [...lines('code'), ...lines('output')]) el.classList.toggle('is-on', on !== null && el.dataset.pair === String(on))
}

function toggle(pair: number): void {
  pressed.value = pressed.value === pair ? null : pair
}

function point(event: MouseEvent): void {
  const line = (event.target as HTMLElement | null)?.closest<HTMLElement>('.line[data-pair]')
  pointed.value = line ? Number(line.dataset.pair) : null
}

onMounted(() => {
  mark()
  light()
})
watch([pressed, pointed], light, { flush: 'post' })
</script>

<template>
  <div ref="root" class="facing-panel" @mouseover="point" @mouseleave="pointed = null">
    <div class="facing-panes">
      <section class="facing-pane" data-pane="code" aria-label="Your code">
        <div class="facing-label">container.ts</div>
        <slot name="code" />
      </section>
      <section class="facing-pane" data-pane="output" aria-label="Build output">
        <div class="facing-label facing-label-output">excerpt</div>
        <slot name="output" />
      </section>
    </div>
    <div class="facing-legend" role="group" aria-label="Pairs of lines">
      <button v-for="(pair, index) in pairs" :key="pair.label" type="button" :aria-pressed="pressed === index + 1 ? 'true' : 'false'" @click="toggle(index + 1)">
        <span class="facing-disc" aria-hidden="true">{{ index + 1 }}</span>
        {{ pair.label }}
      </button>
    </div>
  </div>
</template>
