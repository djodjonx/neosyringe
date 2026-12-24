import * as path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { AnalysisAnswer, AnalysisRequest, GenerationAnswer, GenerationRequest } from '../analysis';

export interface WorkerEvents {
  analysed: (answer: AnalysisAnswer) => void;
  generated: (answer: GenerationAnswer) => void;
  /** The thread ended by itself. The next request starts another one. */
  stopped: (reason: string) => void;
}

/** The thread that holds the compiler. It starts with a request, and starts again after its end when there is another one. */
export class WorkerClient {
  private _worker: Worker | undefined;

  constructor(private readonly _events: WorkerEvents) {}

  post(request: AnalysisRequest | GenerationRequest): void {
    this._ensure().postMessage(request);
  }

  /** Ends the thread, with what it was doing. */
  end(): void {
    const worker = this._worker;
    this._worker = undefined;
    void worker?.terminate();
  }

  private _ensure(): Worker {
    if (this._worker) return this._worker;
    const worker = new Worker(path.join(__dirname, 'analysisWorker.js'), { execArgv: [] });
    this._worker = worker;
    const stop = (reason: string): void => {
      if (this._worker !== worker) return;
      this._worker = undefined;
      this._events.stopped(reason);
    };
    worker.on('message', (value: unknown) => {
      if (this._worker !== worker) return;
      if (isAnalysis(value)) this._events.analysed(value);
      else if (isGeneration(value)) this._events.generated(value);
    });
    worker.on('error', (error: unknown) => stop(error instanceof Error ? error.message : String(error)));
    worker.on('exit', (code) => stop(`Analysis worker exited (${code})`));
    return worker;
  }
}

function isAnalysis(value: unknown): value is AnalysisAnswer {
  return typeof value === 'object' && value !== null && 'id' in value && 'results' in value && typeof value.id === 'number' && Array.isArray(value.results);
}

function isGeneration(value: unknown): value is GenerationAnswer {
  return typeof value === 'object' && value !== null && 'id' in value && 'generated' in value && typeof value.id === 'number' && typeof value.generated === 'object';
}
