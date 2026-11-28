// STUB-IN-RED of scripts/ci/lib/candidate.mjs: exact exports, no check.
export class QualificationRefused extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'QualificationRefused';
    this.code = code;
  }
}

export function integrityOf(_bytes) {
  return '';
}

export function verifyCandidate(_candidate, _requiredChecks = []) {
  return true;
}

export function artifactSetOf(_candidate) {
  return '';
}

export function readCandidate(manifestPath) {
  return { sourceSha: '', packages: [], manifestPath };
}

export function packOnce(_packageDir, _destDir) {
  return { tarball: '', name: '', version: '' };
}

export function sourceShaOf(_root) {
  return '';
}
