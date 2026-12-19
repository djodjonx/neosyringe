/** The part of a compiler diagnostic the message of a tsconfig that cannot be read needs. */
interface ConfigDiagnostic {
  code: number;
  messageText: unknown;
}

/** The compiler's way to turn the text of a diagnostic into a string. */
interface MessageFlattener<Diagnostic extends ConfigDiagnostic> {
  flattenDiagnosticMessageText(messageText: Diagnostic['messageText'], newLine: string): string;
}

/** Excludes TS18003 (no input files). Joins the remaining diagnostic messages. */
export function blockingConfigMessage<Diagnostic extends ConfigDiagnostic>(
  diagnostics: readonly Diagnostic[],
  tsInstance: MessageFlattener<Diagnostic>,
): string | undefined {
  const blocking = diagnostics.filter((diagnostic) => diagnostic.code !== 18003);
  if (blocking.length === 0) return undefined;
  return blocking
    .map((diagnostic) => tsInstance.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
    .join('\n  ');
}
