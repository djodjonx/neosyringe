// What the diagnostic converter of the classic binding takes from the analyzer: the stable code and severity of an error, and
// the two lines (chain, fix) of its actionable form. The binding imports the app layer, never the analyzer.
export {
  chainLineOf,
  fixLineOf,
  stableCodeOf,
  stableSeverityOf,
  toActionableDiagnostic,
} from '../analyzer/errors';
