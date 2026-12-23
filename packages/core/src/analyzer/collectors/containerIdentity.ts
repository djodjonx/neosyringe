import type { ts } from '../shared/plainFacts';
import { basename } from 'node:path';
import type { Syntax, SourceFileRef } from '../../compiler';
import { HashUtils } from '../shared';
import { textOfName } from '../shared/syntaxReads';
import { propertyInitializer } from './objectReaders';

export function getContainerName(syntax: Syntax, configObj: ts.ObjectLiteralExpression): string | undefined {
  const nameValue = propertyInitializer(syntax, configObj, 'name');

  if (nameValue && syntax.is(nameValue, 'StringLiteral')) {
    return textOfName(syntax, nameValue);
  }

  return undefined;
}

/**
 * Generates a unique container ID from the 'name' field or a hash.
 * Priority 1: Use the 'name' field from the config object
 * Priority 2: Generate a stable hash based on file + position + content
 *
 * @param configObject - The configuration object literal
 * @param sourceFile - Source file containing the config
 * @param position - Position of the config in the file
 * @returns Unique container ID
 */
export function generateContainerId(
  syntax: Syntax,
  configObject: ts.ObjectLiteralExpression,
  sourceFile: SourceFileRef,
  position: number
): string {
  // Priority 1: Extract the 'name' field
  const configName = extractConfigName(syntax, configObject);
  if (configName) {
    return configName;
  }

  // Priority 2: Generate a hash using HashUtils
  const fileName = basename(syntax.fileNameOf(sourceFile), '.ts');
  const configText = syntax.textOf(configObject);

  return HashUtils.generateContainerId(fileName, position, configText);
}

/**
 * Extracts the value of the 'name' field from a config object.
 *
 * @param configObject - The configuration object literal
 * @returns The name string or undefined if not present
 */
export function extractConfigName(syntax: Syntax, configObject: ts.ObjectLiteralExpression): string | undefined {
  const nameValue = propertyInitializer(syntax, configObject, 'name');

  // The value should be a string literal
  if (nameValue && syntax.is(nameValue, 'StringLiteral')) {
    return textOfName(syntax, nameValue);
  }

  return undefined;
}
