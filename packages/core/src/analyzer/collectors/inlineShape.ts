import type { ts } from '../shared/plainFacts';
import type { SourceFileRef } from '../../compiler';
import type { ConfigType, LocatedError } from '../types';

const LIST_REMEDY = 'Share registrations with definePartialConfig and list the partial in extends.';

export type ConfigMarker = 'defineBuilderConfig' | 'definePartialConfig';

function inlineShapeMessage(what: string, marker: ConfigMarker, remedy: string): string {
  return `NEO_CONFIG_UNSUPPORTED: ${what} must be written inline in ${marker}. ${remedy}`;
}

export function inlineShapeError(
  node: ts.Node,
  sourceFile: SourceFileRef,
  what: string,
  marker: ConfigMarker,
  remedy: string = LIST_REMEDY,
): LocatedError {
  return {
    type: 'unsupported',
    code: 'NEO_CONFIG_UNSUPPORTED',
    message: inlineShapeMessage(what, marker, remedy),
    node,
    sourceFile,
    context: { reason: 'inline-shape' },
  };
}

/** An `extends` element that is a partial of another package's declarations: a `.d.ts` holds no registration to read. */
export function builtPartialError(node: ts.Node, sourceFile: SourceFileRef, marker: ConfigMarker): LocatedError {
  return {
    type: 'unsupported',
    code: 'NEO_CONFIG_UNSUPPORTED',
    message:
      `NEO_CONFIG_UNSUPPORTED: an extends element of ${marker} comes from the declarations of another package, and built packages share no partial: register its classes in the application, or export TypeScript source in a workspace.`,
    node,
    sourceFile,
    context: { reason: 'inline-shape' },
  };
}

export function markerOf(type: ConfigType): ConfigMarker {
  return type === 'partial' ? 'definePartialConfig' : 'defineBuilderConfig';
}
