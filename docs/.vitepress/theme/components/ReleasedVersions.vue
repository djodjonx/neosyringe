<script setup lang="ts">
/**
 * The versions of the five packages a project installs, as one run of text (`guide/upgrading.md`). They are read from the
 * `package.json` of each package at build time by the data loader of `package-versions.data.ts`: no number is typed here.
 */
import { data } from '../../package-versions.data'

const versions = [
  ['neosyringe', '@djodjonx/neosyringe'],
  ['core', '@djodjonx/neosyringe-core'],
  ['plugin', '@djodjonx/neosyringe-plugin'],
  ['CLI', '@djodjonx/neosyringe-cli'],
  ['LSP', '@djodjonx/neosyringe-lsp'],
].map(([label, name]) => `${label} ${data.find((entry) => entry.name === name)?.version}`)

const text = `${versions.slice(0, -1).join(', ')} and ${versions.at(-1)}`
</script>

<template>
  <span>{{ text }}</span>
</template>
