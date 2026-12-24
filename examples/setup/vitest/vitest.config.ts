import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [neoSyringePlugin.vite({ testOverrides: true })],
});
