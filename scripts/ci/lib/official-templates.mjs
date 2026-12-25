// scripts/ci/lib/official-templates.mjs
export const TEMPLATES = [];
export async function runTemplates() {
  return 0;
}
export function pinnedTemplate(spec) {
  return { name: spec.name, versions: () => '', run: async () => {} };
}
export function latestTemplate(spec) {
  return pinnedTemplate(spec);
}
export async function installPinned(spec) {
  return spec.name;
}
export function productManifests() {
  return {};
}
export function staleProducts() {
  return [];
}
export function archiveName(name) {
  return name;
}
export function placeProducts() {}
