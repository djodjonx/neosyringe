import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.resetModules();
  vi.doUnmock('typescript');
});

describe('typescript load', () => {
  it('core loads with a typescript that exports only version', async () => {
    vi.resetModules();
    vi.doMock('typescript', () => ({ version: '7.0.2', versionMajorMinor: '7.0' }));

    await expect(import('../src/analyzer/index')).resolves.toBeTruthy();
    await expect(import('../src/TSContext')).resolves.toBeTruthy();
  });
});
