<script setup lang="ts">
import { computed } from 'vue'
import { useData, withBase } from 'vitepress'
import { useCopy } from '../home/copy'
import { PULSED, TRACES } from '../home/traces'
import HomeIcon from './HomeIcon.vue'

const { frontmatter } = useData()
const hero = computed(() => frontmatter.value.home.hero)
const { done, copy } = useCopy()
</script>

<template>
  <section class="home-hero">
    <div class="home-hero-in">
      <div class="home-art">
        <div class="home-glow"></div>
        <svg class="home-traces" viewBox="0 0 560 480" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
          <path v-for="trace in TRACES" :key="trace.d" :d="trace.d" />
          <path
            v-for="(trace, at) in TRACES.slice(0, PULSED)"
            :key="`pulse-${trace.d}`"
            class="home-pulse"
            :class="`home-pulse-${at % 3}`"
            :d="trace.d"
          />
          <circle v-for="trace in TRACES" :key="`end-${trace.d}`" :cx="trace.end[0]" :cy="trace.end[1]" r="4" />
        </svg>
        <img :src="withBase(hero.logo.src)" :alt="hero.logo.alt" width="480" height="412" />
      </div>
      <div class="home-txt">
        <h1>{{ hero.title }}</h1>
        <p class="home-lead">{{ hero.lead }}</p>
        <div class="home-acts">
          <a class="home-btn home-btn-p" :href="withBase(hero.primary.link)">{{ hero.primary.text }}<HomeIcon name="arrow" /></a>
          <a class="home-btn home-btn-s" :href="withBase(hero.secondary.link)">{{ hero.secondary.text }}</a>
        </div>
        <p class="home-inst">
          <code>{{ hero.install }}</code>
          <button type="button" class="home-copy" aria-label="Copy install command" @click="copy(hero.install)">
            <HomeIcon :name="done ? 'check' : 'copy'" />
          </button>
        </p>
      </div>
    </div>
  </section>
</template>
