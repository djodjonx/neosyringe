import * as vscode from 'vscode';
import type { Session } from './session';
import { statusOf } from './summary';

/** The state of the containers at the bottom of the window. Nothing before an analysis was asked for, nor without a container. */
export function statusBar(session: Session): vscode.Disposable {
  const item = vscode.window.createStatusBarItem('neosyringe.status', vscode.StatusBarAlignment.Left);
  item.name = 'NeoSyringe';
  item.command = 'neosyringe.showGraph';
  item.tooltip = 'Show the dependency map';
  const listening = session.listen(() => {
    if (session.state === undefined && session.busy) {
      item.text = '$(sync~spin) NeoSyringe';
      item.show();
      return;
    }
    const status = statusOf(session.state, session.model);
    if (status === undefined) return item.hide();
    item.text = `$(${status.bad ? 'error' : 'type-hierarchy'}) ${status.text}`;
    item.show();
  });
  return { dispose: () => { listening.dispose(); item.dispose(); } };
}
