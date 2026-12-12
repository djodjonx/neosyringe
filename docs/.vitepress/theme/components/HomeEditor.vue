<script setup lang="ts">
import { computed } from 'vue'
import { MARKED_LINE } from '../home/code'
import { diagnostic, editorFile, SQUIGGLE } from '../home/diagnostic'
import { indentOf, tokenize } from '../home/highlight'
import HomeIcon from './HomeIcon.vue'

/** The editor of the demo: a static view of `container.ts` with the ILogger line deleted, the squiggle at 11:7, the analyzer's card. */
const rows = computed(() =>
  editorFile
    .replace(/\n$/, '')
    .split('\n')
    .map((line, at) => {
      const number = at + 1
      const indent = Math.min(indentOf(line), 8)
      if (number !== diagnostic.line) return { number, indent, before: tokenize(line.trimStart()), squiggle: [], after: [] }
      const from = diagnostic.column - 1
      return {
        number,
        indent,
        before: tokenize(line.slice(indent, from)),
        squiggle: tokenize(line.slice(from, from + SQUIGGLE.length)),
        after: tokenize(line.slice(from + SQUIGGLE.length)),
      }
    }),
)
</script>

<template>
  <div class="home-editor" aria-label="Editor with container.ts open">
    <div class="home-ed-tabs">
      <span class="home-ed-on">container.ts <i class="home-count">1</i></span>
      <span>main.ts</span>
    </div>
    <div class="home-code-b">
      <template v-for="row in rows" :key="row.number">
        <div class="home-line home-num" :class="{ 'home-cur': row.number === diagnostic.line, 'home-gone': row.number === MARKED_LINE }">
          <b aria-hidden="true">{{ row.number }}</b>
          <span :class="`home-ind-${row.indent}`">
            <span v-for="(token, at) in row.before" :key="`b${at}`" :class="token.cls ? `home-t-${token.cls}` : undefined">{{ token.text }}</span><span v-if="row.squiggle.length" class="home-sq"><span v-for="(token, at) in row.squiggle" :key="`s${at}`" :class="token.cls ? `home-t-${token.cls}` : undefined">{{ token.text }}</span></span><span v-for="(token, at) in row.after" :key="`a${at}`" :class="token.cls ? `home-t-${token.cls}` : undefined">{{ token.text }}</span>{{ row.before.length + row.squiggle.length ? '' : ' ' }}
          </span>
        </div>
        <div v-if="row.number === diagnostic.line" class="home-peek" role="note" aria-label="Editor diagnostic">
          <div class="home-peek-h"><HomeIcon name="x" />Error<small>container.ts {{ diagnostic.line }}:{{ diagnostic.column }}</small></div>
          <p>[NeoSyringe] {{ diagnostic.code }}: {{ diagnostic.message }}</p>
          <div class="home-rel">
            <p><b>Dependency chain:</b> {{ diagnostic.chain.join(' -> ') }}</p>
            <p><b>Fix:</b> {{ diagnostic.fix }}</p>
          </div>
        </div>
      </template>
    </div>
    <div class="home-ed-st">
      <span class="home-ed-err"><HomeIcon name="x" />1 error</span>
      <span>Ln {{ diagnostic.line }}, Col {{ diagnostic.column }}</span>
      <span>TypeScript</span>
    </div>
  </div>
</template>
