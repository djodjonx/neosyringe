import type { ts } from '../shared/plainFacts';
import type { Syntax, SourceFileRef } from '../../compiler';
import type { ConfigType, LocatedError } from '../types';
import { PARTIAL_INITIALIZATION_MESSAGE, PARTIAL_SCOPE_INPUTS_MESSAGE } from '../parsers/ConfigParser';
import { findProperty } from './objectReaders';

/** `scopeInputs` of a partial. The type refuses it too (`PartialConfig` has no such member). */
export function partialInputErrors(syntax: Syntax, configArg: ts.ObjectLiteralExpression, type: ConfigType, sourceFile: SourceFileRef): LocatedError[] {
  const property = type === 'partial' ? findProperty(syntax, configArg, 'scopeInputs') : undefined;
  if (!property) return [];
  return [{ type: 'unsupported', code: 'NEO_CONFIG_UNSUPPORTED', message: PARTIAL_SCOPE_INPUTS_MESSAGE, node: property, sourceFile, context: { reason: 'partial-scope-inputs' } }];
}

/** `initialization` of a partial. The type refuses it too (`PartialConfig` has no such member): the bound belongs to the builder. */
export function partialInitializationErrors(syntax: Syntax, configArg: ts.ObjectLiteralExpression, type: ConfigType, sourceFile: SourceFileRef): LocatedError[] {
  const property = type === 'partial' ? findProperty(syntax, configArg, 'initialization') : undefined;
  if (!property) return [];
  return [{ type: 'unsupported', code: 'NEO_CONFIG_UNSUPPORTED', message: PARTIAL_INITIALIZATION_MESSAGE, node: property, sourceFile, context: { reason: 'partial-initialization' } }];
}
