import * as vscode from 'vscode';
import { ProjectDiagnostics } from './diagnostics';

/** What the extension writes to the editor, apart from the panel: its output channel and the Problems panel. */
export const outputChannel = vscode.window.createOutputChannel('NeoSyringe');
export const collection = vscode.languages.createDiagnosticCollection('neosyringe');
/** The Problems panel entries of the analyzer: replaced at each analysis of a project, cleared with the workspace. */
export const diagnostics = new ProjectDiagnostics(collection);
