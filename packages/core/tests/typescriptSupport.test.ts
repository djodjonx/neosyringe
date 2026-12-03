import { describe, expect, it } from 'vitest';
import { checkTypeScript, SUPPORTED_TYPESCRIPT, unsupportedTypeScriptMessage } from '../src/TSContext';

const MESSAGE_702 = 'NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ~5.9.3 || ~6.0.3; found 7.0.2. Install a supported version: npm install -D "typescript@~5.9.3 || ~6.0.3".';

describe('typescript support', () => {
  it('checkTypeScript is ok on 5.9.3 and 6.0.3, unsupported on 5.9.2, 6.1.0 and 7.0.2', () => {
    expect(SUPPORTED_TYPESCRIPT).toBe('~5.9.3 || ~6.0.3');
    expect(checkTypeScript('5.9.3')).toBe('ok');
    expect(checkTypeScript('6.0.3')).toBe('ok');
    expect(checkTypeScript('5.9.2')).toBe('unsupported');
    expect(checkTypeScript('5.10.0')).toBe('unsupported');
    expect(checkTypeScript('6.1.0')).toBe('unsupported');
    expect(checkTypeScript('7.0.2')).toBe('unsupported');
    expect(checkTypeScript('6.1.0-beta')).toBe('unknown');
    expect(unsupportedTypeScriptMessage('7.0.2')).toBe(MESSAGE_702);
  });

  it('unsupportedTypeScriptMessage names the code, the range and the version', () => {
    expect(unsupportedTypeScriptMessage('7.0.2')).toBe(MESSAGE_702);
  });
});
