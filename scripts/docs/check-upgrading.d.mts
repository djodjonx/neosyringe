/**
 * Checks that the newest `## X.Y → X.Y` section of the Upgrading page ends on the minor of the runtime version. One line per
 * problem, which names the page. An empty list means the page is up to date.
 */
export function checkUpgrading(page: string, runtimeVersion: string): string[]
