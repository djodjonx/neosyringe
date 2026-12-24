import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  webpack: (config) => {
    config.plugins.push(neoSyringePlugin.webpack());
    return config;
  }
};

export default nextConfig;
