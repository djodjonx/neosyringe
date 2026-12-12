<script setup lang="ts">
import { computed } from 'vue'
import { useData } from 'vitepress'

const { frontmatter } = useData()
const columns = computed<{ title: string; text: string; code: string }[]>(() => frontmatter.value.home.columns)
</script>

<template>
  <div class="home-columns">
    <div v-for="column in columns" :key="column.title">
      <h3>{{ column.title }}</h3>
      <p>{{ column.text }}</p>
      <code>{{ column.code }}</code>
    </div>
  </div>
</template>
