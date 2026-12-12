<script setup lang="ts">
import { computed } from 'vue'
import { useData } from 'vitepress'
import { containerCode, mainCode, MARKED_LINE } from '../home/code'
import HomeCode from './HomeCode.vue'
import HomeEditor from './HomeEditor.vue'

const { frontmatter } = useData()
const demo = computed(() => frontmatter.value.home.demo)
</script>

<template>
  <section class="home-sec">
    <h2 class="home-sec-h">{{ demo.title }}</h2>
    <p class="home-sec-p">{{ demo.text }}</p>
    <div class="home-demo">
      <div class="home-write">
        <p class="home-lab">{{ demo.writeLabel }}</p>
        <HomeCode name="container.ts" :code="containerCode" numbered :marked="MARKED_LINE" />
        <HomeCode name="main.ts" :code="mainCode" />
      </div>
      <div class="home-see">
        <p class="home-lab">{{ demo.editorLabel }}</p>
        <HomeEditor />
        <p class="home-note">{{ demo.note }}</p>
      </div>
    </div>
  </section>
</template>
