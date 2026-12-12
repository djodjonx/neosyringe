<script setup lang="ts">
import { data as packages } from '../package-versions.data';
</script>

<template>
  <table>
    <thead><tr><th>Package</th><th>Directory</th><th>Version</th></tr></thead>
    <tbody>
      <tr v-for="pkg in packages" :key="pkg.directory">
        <td data-l="Package"><code>{{ pkg.name }}</code></td>
        <td data-l="Directory"><code>{{ pkg.directory }}</code></td>
        <td data-l="Version"><code>{{ pkg.version }}</code></td>
      </tr>
    </tbody>
  </table>
</template>
