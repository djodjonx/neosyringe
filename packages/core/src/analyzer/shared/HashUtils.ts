import * as crypto from 'node:crypto';
import * as path from 'node:path';
import type { ts } from './plainFacts';

import { relativeToRoot } from './projectRelative';
import type { SymbolRef, Syntax } from '../../compiler';

/**
 * Utilities for generating deterministic hashes used in token ID generation.
 *
 * These utilities ensure consistency across different execution contexts
 * (LSP plugin vs build plugin) and platforms (Windows vs Unix) by normalizing
 * paths and using stable hash functions.
 *
 * Two hash algorithms are used intentionally for different purposes:
 * - `hashFilePath`: crypto MD5 (stable, cross-platform) — for token IDs that must be
 *   identical between the LSP plugin and build plugin across sessions
 * - `hashString`: Java String.hashCode()-style numeric hash (lightweight) — for container IDs where
 *   cross-session stability is less critical and speed matters
 *
 * @example
 * ```typescript
 * // Generate token ID for a symbol
 * const tokenId = HashUtils.generateTokenId(symbol, sourceFile, root, syntax);
 * // Returns: "ILogger_a1b2c3d4"
 *
 * // Generate container ID
 * const containerId = HashUtils.generateContainerId('myFile', 100, configText);
 * // Returns: "Container_x9y8z7w6"
 * ```
 */
export class HashUtils {
  /**
   * Generates an MD5 hash (8 characters) from a file path.
   *
   * Ensures cross-environment consistency by:
   * 1. Converting to a path relative to the `root` the caller gives (not `process.cwd()`)
   *    so that the LSP plugin and the build plugin produce identical token IDs.
   * 2. Normalizing separators to POSIX style (Windows vs Unix)
   * 3. Using MD5 for deterministic output
   *
   * @param filePath - Absolute file path to hash
   * @param root - The project root the path is measured from
   * @returns 8-character hex hash
   *
   * @example
   * ```typescript
   * // In build plugin (the plugin gives the project root):
   * HashUtils.hashFilePath('project/src/Logger.ts', 'project');
   * // Returns: "a1b2c3d4"  (relative: "src/Logger.ts")
   *
   * // In LSP plugin (the root comes from the tsserver project):
   * HashUtils.hashFilePath('project/src/Logger.ts', 'project');
   * // Returns: "a1b2c3d4"  ← same, even though process.cwd() differs between contexts
   * ```
   */
  static hashFilePath(filePath: string, root: string): string {
    // Get relative path to ensure consistency across environments
    let relativePath = relativeToRoot(root, filePath);

    // Normalize to POSIX style (forward slashes) for Windows compatibility
    relativePath = relativePath.split(path.sep).join('/');

    // Create deterministic MD5 hash
    return crypto
      .createHash('md5')
      .update(relativePath)
      .digest('hex')
      .substring(0, 8);
  }

  /**
   * Generates a simple numeric hash from a string.
   *
   * Uses a lightweight Java String.hashCode()-style multiplier-31 hash (NOT cryptographic MD5)
   * for speed when cryptographic strength is not needed.
   *
   * For cross-session stable hashing (token IDs), use {@link hashFilePath} instead.
   *
   * @param str - String to hash
   * @returns 8-character hex hash (padded with zeros if needed)
   *
   * @example
   * ```typescript
   * HashUtils.hashString('myContainerConfig');
   * // Returns: "0f4e5d6c" (always 8 characters)
   * ```
   */
  static hashString(str: string): string {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32-bit integer
    }
    // Convert to hex and pad to 8 characters
    return Math.abs(hash).toString(16).padStart(8, '0').substring(0, 8);
  }

  /**
   * Generates a unique token ID for a TypeScript symbol.
   *
   * Format: `{symbolName}_{fileHash}`
   *
   * The file hash ensures that symbols with the same name in different files
   * get unique IDs, avoiding collisions.
   *
   * @param symbol - TypeScript symbol to generate ID for
   * @param sourceFile - Source file containing the symbol
   * @param root - The project root the file is measured from
   * @param syntax - The reads on the tree the file comes from
   * @returns Unique token ID
   *
   * @example
   * ```typescript
   * // File: src/services/Logger.ts
   * interface ILogger { }
   * const tokenId = HashUtils.generateTokenId(loggerSymbol, sourceFile, root, syntax);
   * // Returns: "ILogger_a1b2c3d4"
   *
   * // File: src/shared/Logger.ts
   * interface ILogger { }
   * const tokenId = HashUtils.generateTokenId(loggerSymbol, sourceFile, root, syntax);
   * // Returns: "ILogger_x9y8z7w6" (different file = different hash)
   * ```
   */
  /**
   * Shortens a canonical descriptor to 8 hex characters.
   * `hashFn` is a test seam. Production calls omit it and use MD5.
   */
  static hashDescriptor(text: string, hashFn?: (value: string) => string): string {
    const full = hashFn ? hashFn(text) : crypto.createHash('md5').update(text).digest('hex');
    return full.slice(0, 8);
  }

  static generateTokenId(symbol: SymbolRef, sourceFile: ts.SourceFile, root: string, syntax: Syntax): string {
    const { name } = symbol;
    const hash = this.hashFilePath(syntax.fileNameOf(sourceFile), root);
    return `${name}_${hash}`;
  }

  /**
   * Generates a unique container ID for a configuration.
   *
   * Used when no explicit 'name' field is provided in defineBuilderConfig.
   * Combines file name, position, and config text for uniqueness.
   *
   * @param fileName - Base name of the file (without extension)
   * @param position - AST node position in the file
   * @param configText - Text content of the configuration
   * @returns Container ID in format "Container_{hash}"
   *
   * @example
   * ```typescript
   * const id = HashUtils.generateContainerId('container', 1234, '{ injections: [...] }');
   * // Returns: "Container_a1b2c3d4"
   * ```
   */
  static generateContainerId(fileName: string, position: number, configText: string): string {
    const hashInput = `${fileName}:${position}:${configText}`;
    const hash = this.hashString(hashInput);
    return `Container_${hash}`;
  }
}
