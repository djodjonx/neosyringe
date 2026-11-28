export interface PilotBundle {
  readonly code: string;
  readonly warnings: readonly string[];
}

export interface SoakReport {
  readonly cycles: number;
  readonly ownedBuilt: number;
  readonly ownedDisposed: number;
  readonly borrowedBuilt: number;
  readonly borrowedDisposed: number;
  readonly txLate: number;
  readonly activeScopes: number | undefined;
  readonly listeners: number;
  readonly inFlight: number;
  readonly skipped: number;
  readonly reported: number;
  readonly drained: { readonly completed: boolean; readonly pending: number };
}

export interface SoakPilot {
  start(options: {
    report: (error: unknown) => unknown;
    observation?: { publish(message: unknown): void };
    record?: boolean;
  }): Promise<SoakServer>;
}

export interface SoakServer {
  readonly port: number;
  readonly ports: {
    readonly probe: {
      get(name: string): number;
      waitFor(event: string): Promise<void>;
    };
    readonly holds: {
      whenWaiting(name: string): Promise<void>;
      release(name: string): void;
    };
  };
  inFlight(): number;
  idle(): Promise<void>;
  listeners(): number;
  activeScopes(): number | undefined;
  drain(options: { deadline: AbortSignal }): Promise<{ completed: boolean; pending: number }>;
  shutdown(options: { deadline: AbortSignal }): Promise<{ completed: boolean; pending: number }>;
}

export interface LatencySummary {
  readonly count: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
}

export function buildPilotBundle(options: { observation: boolean }): Promise<PilotBundle>;
export function loadPilotBundle(code: string): SoakPilot & Record<string, unknown>;
export function bundleProgram(
  source: string,
  pluginOptions: { testOverrides?: boolean; observation?: boolean },
  nodeEnv?: string,
): Promise<string>;
export function loadBundleModule(code: string): unknown;
export function disposePilotBuilds(): void;
export function call(
  agent: unknown,
  port: number,
  headers: Record<string, string>,
): { done: Promise<{ status: number } | Error>; abort(): void };
export function soakScenario(index: number): string;
export function runSoak(
  entry: SoakPilot,
  options: { cycles: number; wave?: number; onWave?: (done: number) => void },
): Promise<SoakReport>;
export function expectedSoak(cycles: number): SoakReport;
export function verifyVariantResults(di: unknown, manual: unknown): void;
export function percentile(samples: readonly number[], p: number): number;
export function latencySummary(samples: readonly number[]): LatencySummary;
export function measureVariants<V extends { readonly name: string }, R extends object>(
  variants: readonly V[],
  hooks: { verify: (variant: V) => void | Promise<void>; sample: (variant: V) => R | Promise<R> },
): Promise<(R & { name: string })[]>;
