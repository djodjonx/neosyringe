// Stub so the red test typechecks. The verdict is always pass, so B1's assertion fails.
export function comparePilotRuns() {
  return [{ name: 'cpuMsPerRequest', verdict: 'pass', ratio: 1, noise: 0 }];
}
