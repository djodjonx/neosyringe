<script setup lang="ts">
/**
 * The version of `@djodjonx/neosyringe` in the header (DESIGN.md "Header": version, mono 13px). It is read from the
 * `package.json` of the package at build time by the data loader of `package-versions.data.ts`: no number is typed here.
 */
import { computed } from 'vue'
import { data } from '../../package-versions.data'

const version = computed(() => data.find((entry) => entry.name === '@djodjonx/neosyringe')?.version)
</script>

<template>
  <span v-if="version" class="neo-version">v{{ version }}</span>
</template>
