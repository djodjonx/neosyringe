import { parentPort } from 'node:worker_threads';
import { analyseProject, discoverTsconfigs, type AnalysisAnswer, type AnalysisRequest } from './analysis';

parentPort?.on('message', (value: unknown) => {
  if (!isRequest(value) || parentPort === null) return;
  const tsconfigs = value.tsconfigs ?? discoverTsconfigs(value.workspaceRoot);
  const answer: AnalysisAnswer = {
    id: value.id,
    results: tsconfigs.map((tsconfig) => analyseProject(tsconfig, value.workspaceRoot)),
  };
  parentPort.postMessage(answer);
});

function isRequest(value: unknown): value is AnalysisRequest {
  if (typeof value !== 'object' || value === null) return false;
  if (!('id' in value) || !('workspaceRoot' in value) || !('tsconfigs' in value)) return false;
  const { id, workspaceRoot, tsconfigs } = value;
  return typeof id === 'number'
    && typeof workspaceRoot === 'string'
    && (tsconfigs === null || (Array.isArray(tsconfigs) && tsconfigs.every((item) => typeof item === 'string')));
}
