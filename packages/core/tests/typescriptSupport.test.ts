import { describe, expect, it } from 'vitest';
import { checkTypeScript, SUPPORTED_TYPESCRIPT, unsupportedTypeScriptMessage } from '../src/TSContext';

const RANGE = '~5.9.3 || ~6.0.3 || ~7.1.2';
const MESSAGE_702 = `NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ${RANGE}; found 7.0.2. Install a supported version: npm install -D "typescript@${RANGE}".`;

describe('typescript support', () => {
  it('checkTypeScript is ok on 5.9.3 and 6.0.3, unsupported on 5.9.2, 6.1.0 and 7.0.2', () => {
    expect(SUPPORTED_TYPESCRIPT).toBe(RANGE);
    expect(checkTypeScript('5.9.3')).toBe('ok');
    expect(checkTypeScript('6.0.3')).toBe('ok');
    expect(checkTypeScript('5.9.2')).toBe('unsupported');
    expect(checkTypeScript('5.10.0')).toBe('unsupported');
    expect(checkTypeScript('6.1.0')).toBe('unsupported');
    expect(checkTypeScript('7.0.2')).toBe('unsupported');
    expect(checkTypeScript('6.1.0-beta')).toBe('unknown');
    expect(unsupportedTypeScriptMessage('7.0.2')).toBe(MESSAGE_702);
  });

  it('7.1 bounds', () => {
    expect(checkTypeScript('7.1.1')).toBe('unsupported');
    expect(checkTypeScript('7.1.2')).toBe('ok');
    expect(checkTypeScript('7.1.3')).toBe('ok');
    expect(checkTypeScript('7.1.10')).toBe('ok');
    expect(checkTypeScript('7.0.9')).toBe('unsupported');
    expect(checkTypeScript('7.2.0')).toBe('unsupported');
    expect(checkTypeScript('8.0.0')).toBe('unsupported');
    expect(checkTypeScript('7.1.2-beta')).toBe('unknown');
  });

  it('version table', () => {
    for (const version of ['7.2.0-dev.20261217.1', '7.0.0-dev.1', '8.0.0-beta', '7.1.0-beta', '7.1.1-rc']) {
      expect(checkTypeScript(version), version).toBe('unsupported');
    }
    for (const version of ['7.1.2-beta', '7.1.3-dev.1', '6.1.0-beta', '6.0.3-beta.1']) {
      expect(checkTypeScript(version), version).toBe('unknown');
    }
  });

  it('unsupportedTypeScriptMessage names the code, the range and the version', () => {
    expect(unsupportedTypeScriptMessage('7.0.2')).toBe(MESSAGE_702);
    expect(unsupportedTypeScriptMessage('7.2.0')).toBe(
      `NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ${RANGE}; found 7.2.0. Install a supported version: npm install -D "typescript@${RANGE}".`,
    );
  });

  it('the message names 5.9, 6.0, 7.1', () => {
    const message = unsupportedTypeScriptMessage('8.0.0');
    for (const line of ['~5.9.3', '~6.0.3', '~7.1.2']) expect(message).toContain(line);
    expect(message).toContain('found 8.0.0');
  });
});
