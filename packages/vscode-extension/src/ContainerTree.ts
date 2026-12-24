import * as vscode from 'vscode';
import type { IconName } from './map/html';
import type { PanelTarget } from './panel/protocol';
import type { Session } from './session';
import { statusOf } from './summary';
import { treeOf, type TreeNode } from './tree';

export const VIEW = 'neosyringe.containers';

/** The icons of the theme, the same drawings as on the map, with the colours VS Code gives to symbols. */
const ICONS: Partial<Record<IconName, [string, string?]>> = {
  class: ['symbol-class', 'symbolIcon.classForeground'],
  multi: ['versions', 'symbolIcon.classForeground'],
  factory: ['symbol-method', 'symbolIcon.methodForeground'],
  value: ['symbol-constant', 'symbolIcon.variableForeground'],
  alias: ['references', 'symbolIcon.variableForeground'],
  input: ['sign-in', 'symbolIcon.variableForeground'],
  error: ['error', 'list.errorForeground'],
};

/** The containers in the side bar. It asks for the analysis when it is shown, and follows the service the map shows. */
export class ContainerTree implements vscode.TreeDataProvider<TreeNode> {
  private readonly _changed = new vscode.EventEmitter<void>();
  private readonly _view: vscode.TreeView<TreeNode>;
  private readonly _byId = new Map<string, TreeNode>();
  private readonly _waiting: Array<() => void> = [];
  private _roots: TreeNode[] | undefined;
  readonly onDidChangeTreeData = this._changed.event;

  constructor(private readonly _session: Session) {
    this._view = vscode.window.createTreeView(VIEW, { treeDataProvider: this, showCollapseAll: true });
    _session.listen((event) => {
      if (event !== 'state') return;
      this._roots = undefined;
      const status = statusOf(_session.state, _session.model);
      const errors = _session.model.families.reduce((sum, family) => sum + family.causes.filter(({ severity }) => severity === 'error').length, 0);
      this._view.badge = errors === 0 ? undefined : { value: errors, tooltip: status?.text ?? '' };
      for (const resolve of this._waiting.splice(0)) resolve();
      this._changed.fire();
    });
  }

  dispose(): void {
    this._view.dispose();
  }

  /** The side bar shows it is working until the first answer. */
  async getChildren(node?: TreeNode): Promise<TreeNode[]> {
    if (node !== undefined) return node.children;
    this._session.start();
    if (this._session.state === undefined) await new Promise<void>((resolve) => this._waiting.push(resolve));
    return this._nodes();
  }

  getParent(node: TreeNode): TreeNode | undefined {
    return node.parent;
  }

  getTreeItem(node: TreeNode): vscode.TreeItem {
    const state = node.children.length === 0 ? vscode.TreeItemCollapsibleState.None : node.open ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed;
    const item = new vscode.TreeItem(node.label, state);
    item.id = node.id;
    item.description = node.note;
    if (node.tooltip !== undefined) item.tooltip = node.tooltip;
    const [icon, color] = (node.icon === undefined ? undefined : ICONS[node.icon]) ?? [];
    if (icon !== undefined) item.iconPath = new vscode.ThemeIcon(icon, new vscode.ThemeColor(node.bad ? 'list.errorForeground' : (color ?? 'foreground')));
    // A click on a line with children opens it: the map is then one click further, on a service.
    if (node.target !== undefined && node.children.length === 0) {
      item.command = { command: 'neosyringe.showService', title: 'Show on the map', arguments: [node.target.container, node.target.registration] };
    }
    return item;
  }

  /** Selects the service the map shows, without taking the focus, when the side bar is on this view. */
  follow({ container, registration }: PanelTarget): void {
    if (!this._view.visible) return;
    this._nodes();
    const node = this._byId.get(registration === undefined ? container : `${container}\n${registration}`);
    if (node !== undefined && !this._view.selection.includes(node)) void this._view.reveal(node, { select: true, focus: false }).then(undefined, () => undefined);
  }

  private _nodes(): TreeNode[] {
    if (this._roots !== undefined) return this._roots;
    this._roots = treeOf(this._session.state, this._session.model);
    this._byId.clear();
    const add = (node: TreeNode): void => {
      this._byId.set(node.id, node);
      node.children.forEach(add);
    };
    this._roots.forEach(add);
    return this._roots;
  }
}
