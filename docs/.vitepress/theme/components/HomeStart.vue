<script setup lang="ts">
import { computed } from 'vue'
import { useData, withBase } from 'vitepress'
import HomeIcon from './HomeIcon.vue'

const { frontmatter } = useData()
const start = computed(() => frontmatter.value.home.start)
</script>

<template>
  <section class="home-start">
    <div class="home-start-in">
      <div>
        <h2 class="home-sec-h">{{ start.title }}</h2>
        <p class="home-sec-p">{{ start.text }}</p>
        <div class="home-install vp-doc"><slot /></div>
        <a class="home-btn home-btn-p" :href="withBase(start.button.link)">{{ start.button.text }}<HomeIcon name="arrow" /></a>
      </div>
      <div>
        <h3 class="home-tools-h">{{ start.toolsTitle }}</h3>
        <ul class="home-tools">
          <li v-for="tool in start.tools" :key="tool.link">
            <a :href="withBase(tool.link)"><b>{{ tool.name }}</b><code>{{ tool.call }}</code><HomeIcon name="chev" /></a>
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>
