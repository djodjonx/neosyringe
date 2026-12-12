<script setup lang="ts">
import { computed } from 'vue'
import { indentOf, tokenize } from '../home/highlight'
import { useCopy } from '../home/copy'
import HomeIcon from './HomeIcon.vue'

const props = defineProps<{
  /** The file name in the header. */
  name: string
  /** The text of the file. A final newline is not a line. */
  code: string
  /** Show the line numbers (the editor style). */
  numbered?: boolean
  /** The 1-based line that is marked, in orange. */
  marked?: number
}>()

const { done, copy } = useCopy()
const lines = computed(() =>
  props.code
    .replace(/\n$/, '')
    .split('\n')
    .map((line) => ({ indent: Math.min(indentOf(line), 8), tokens: tokenize(line.trimStart()) })),
)
</script>

<template>
  <div class="home-code">
    <div class="home-code-h">
      <span class="home-fname">{{ name }}</span>
      <button type="button" class="home-copy" :aria-label="`Copy ${name}`" @click="copy(code)">
        <HomeIcon :name="done ? 'check' : 'copy'" />
      </button>
    </div>
    <div class="home-code-b">
      <div v-for="(line, at) in lines" :key="at" class="home-line" :class="{ 'home-num': numbered, 'home-mk': marked === at + 1 }">
        <b v-if="numbered" aria-hidden="true">{{ at + 1 }}</b>
        <span :class="`home-ind-${line.indent}`"><span v-for="(token, to) in line.tokens" :key="to" :class="token.cls ? `home-t-${token.cls}` : undefined">{{ token.text }}</span>{{ line.tokens.length ? '' : ' ' }}</span>
      </div>
    </div>
  </div>
</template>
