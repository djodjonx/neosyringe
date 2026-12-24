import { parentPort } from 'node:worker_threads';
import { chooseCompiler, closeCompiler } from './compilerChoice';
import { analyseProject, discoverTsconfigs, type AnalysisAnswer, type AnalysisRequest, type GenerationAnswer, type GenerationRequest } from './analysis';
import { generatedCode } from './panel/generated';

parentPort?.on('message', (value: unknown) => {
  if (isGeneration(value)) parentPort?.postMessage(generate(value));
  if (!isRequest(value) || parentPort === null) return;
  const tsconfigs = value.tsconfigs ?? discoverTsconfigs(value.workspaceRoot);
  const choice = chooseCompiler(value.workspaceRoot, value.trusted === true);
  let results: AnalysisAnswer['results'];
  try {
    results = tsconfigs.map((tsconfig) => analyseProject(tsconfig, value.workspaceRoot, undefined, choice.selected));
  } finally {
    // The native compiler is a process of its own: it ends with the analysis, whatever happened.
    closeCompiler(choice.selected);
  }
  const answer: AnalysisAnswer = { id: value.id, results, compiler: choice.lines };
  parentPort.postMessage(answer);
});

function generate(request: GenerationRequest): GenerationAnswer {
  const choice = chooseCompiler(request.workspaceRoot, request.trusted === true);
  try {
    return { id: request.id, generated: generatedCode(request.generate, choice.selected) };
  } finally {
    closeCompiler(choice.selected);
  }
}

function isGeneration(value: unknown): value is GenerationRequest {
  return typeof value === 'object' && value !== null && 'id' in value && 'generate' in value && 'workspaceRoot' in value
    && typeof value.id === 'number' && typeof value.workspaceRoot === 'string' && typeof value.generate === 'object' && value.generate !== null;
}

function isRequest(value: unknown): value is AnalysisRequest {
  if (typeof value !== 'object' || value === null) return false;
  if (!('id' in value) || !('workspaceRoot' in value) || !('tsconfigs' in value)) return false;
  const { id, workspaceRoot, tsconfigs } = value;
  return typeof id === 'number'
    && typeof workspaceRoot === 'string'
    && (!('trusted' in value) || typeof value.trusted === 'boolean')
    && (tsconfigs === null || (Array.isArray(tsconfigs) && tsconfigs.every((item) => typeof item === 'string')));
}
