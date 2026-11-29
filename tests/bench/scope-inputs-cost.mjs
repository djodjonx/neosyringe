// Stub so the red test typechecks. The check reports a copy that was kept, so SI1's assertion fails.
export async function verifyScopeFixture() {
  return { same: false, released: false };
}

export async function collectReport() {
  return [];
}
