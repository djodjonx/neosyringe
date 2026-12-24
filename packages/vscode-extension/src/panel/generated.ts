import * as path from 'node:path';
import { planFileTransform, type FilePlan, type PlannedEdit } from '@djodjonx/neosyringe-core/app';
import type { SelectedBinding } from '@djodjonx/neosyringe-core/context';
import type { PanelRegistration, Place } from './protocol';

export interface GeneratedRequest {
  tsconfig: string;
  /** Where the container is declared: the file to transform. */
  container: Place;
  registration: PanelRegistration;
}

/** The file as the build writes it, and where the service is made in it; or why there is none. */
export type GeneratedAnswer = { text: string; offset: number } | { error: string };

type Transform = Extract<FilePlan, { kind: 'transform' }>;

/** Runs the transform of the build on one file, with its default options. Nothing is written. */
export function generatedCode(request: GeneratedRequest, chosen: SelectedBinding): GeneratedAnswer {
  if ('unsupported' in chosen) return { error: chosen.unsupported };
  const { binding } = chosen;
  const { tsconfig, container } = request;
  try {
    const resolved = binding.resolveProject({ cwd: path.dirname(tsconfig), project: tsconfig });
    const view = binding.openView(resolved);
    try {
      const source = view.sourceFile(container.file);
      if (source === undefined) return { error: `${container.file} is not in ${tsconfig}` };
      const plan = planFileTransform({
        view,
        file: container.file,
        context: { root: resolved.root, validation: 'strict' },
        options: {
          debugHelpers: false,
          testOverrides: false,
          tsconfig,
          dependenciesOf: () => [],
          state: { registeredTokens: new Set(), usedTokens: new Map(), generatedContainerVars: new Set() },
        },
      });
      if (plan.kind === 'skip') return { error: `${container.file} declares no container` };
      const [blocking] = plan.diagnostics;
      if (blocking !== undefined) return { error: blocking.message };
      return applied(view.syntax.fullTextOf(source), plan, request);
    } finally {
      view.close();
    }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

function applied(text: string, plan: Transform, request: GeneratedRequest): GeneratedAnswer {
  let written = '';
  let from = 0;
  let offset = 0;
  for (const edit of [...plan.edits].sort((left, right) => left.start - right.start || left.end - right.end)) {
    written += text.slice(from, edit.start);
    if (edit.start <= request.container.start && edit.end >= request.container.end) offset = written.length + serviceIn(edit, plan, request.registration);
    written += edit.text;
    from = edit.end;
  }
  return { text: written + text.slice(from), offset };
}

/** Where the code of a container makes the service: its copied factory or value, else `new Class(`, else the container class. */
function serviceIn(edit: PlannedEdit, plan: Transform, registration: PanelRegistration): number {
  const { place } = registration;
  const files = [plan.file, ...plan.copies.map((copy) => copy.file)];
  const copy = (edit.copies ?? []).find((candidate) =>
    place !== undefined && files[candidate.source ?? 0] === place.file && candidate.orig >= place.start && candidate.orig < place.end);
  if (copy !== undefined) return copy.gen;
  const container = Math.max(0, edit.text.search(/^class NeoContainer_/m));
  if (registration.kind !== 'class') return container;
  const made = new RegExp(`\\bnew ${escaped(registration.provider ?? registration.name)}\\(`).exec(edit.text.slice(container));
  return made === null ? container : container + made.index;
}

const escaped = (name: string): string => name.replace(/[$.*+?^{}()|[\]\\]/g, '\\$&');
