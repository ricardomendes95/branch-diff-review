const vscode = require('vscode');
const path = require('path');

function sig(f) { return `${f.additions}-${f.deletions}`; }

function buildTree(files) {
  const root = { type: 'folder', name: '', path: '', children: new Map() };
  for (const f of files) {
    const parts = f.path.split('/');
    let node = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const part = parts[i];
      if (!node.children.has(part)) {
        node.children.set(part, {
          type: 'folder', name: part,
          path: (node.path ? node.path + '/' : '') + part,
          children: new Map()
        });
      }
      node = node.children.get(part);
    }
    const fileName = parts[parts.length - 1];
    node.children.set(fileName, { type: 'file', name: fileName, path: f.path, file: f });
  }
  return root;
}

// Colapsa pastas com um único filho-pasta (src -> src/components), igual GitHub.
function absorb(node) {
  if (node.type !== 'folder') return node;
  for (const key of Array.from(node.children.keys())) {
    node.children.set(key, absorb(node.children.get(key)));
  }
  while (node.name && node.children.size === 1) {
    const only = node.children.values().next().value;
    if (only.type !== 'folder') break;
    node.name = node.name + '/' + only.name;
    node.path = only.path;
    node.children = only.children;
  }
  return node;
}

function setParents(node, parent) {
  node.parent = parent;
  if (node.type === 'folder') for (const c of node.children.values()) setParents(c, node);
}

function childrenOf(node) {
  const arr = [...node.children.values()];
  arr.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  return arr;
}

class DiffProvider {
  constructor() {
    this._emitter = new vscode.EventEmitter();
    this.onDidChangeTreeData = this._emitter.event;
    this.root = { type: 'folder', name: '', path: '', children: new Map() };
    this.flatFiles = [];
    this.dir = '';
    // injetados pelo extension.js
    this.isReviewed = () => false;
    this.getNotes = () => [];
  }

  setData(files) {
    this.root = absorb(buildTree(files));
    setParents(this.root, undefined);
    this.flatFiles = [];
    this._flat(this.root);
    this._emitter.fire();
  }

  _flat(node) {
    for (const child of childrenOf(node)) {
      if (child.type === 'folder') this._flat(child);
      else this.flatFiles.push(child);
    }
  }

  refresh() { this._emitter.fire(); }

  getParent(node) {
    return (!node || node.parent === this.root) ? undefined : node.parent;
  }

  getChildren(element) {
    if (!element) return childrenOf(this.root);
    if (element.type === 'folder') return childrenOf(element);
    if (element.type === 'file') {
      const notes = this.getNotes(element.file.path) || [];
      return notes.map((text, i) => ({
        type: 'note', text, index: i, filePath: element.file.path, parent: element
      }));
    }
    return [];
  }

  getTreeItem(node) {
    if (node.type === 'folder') {
      const item = new vscode.TreeItem(node.name, vscode.TreeItemCollapsibleState.Expanded);
      item.iconPath = vscode.ThemeIcon.Folder;
      item.contextValue = 'folder';
      return item;
    }

    if (node.type === 'note') {
      const item = new vscode.TreeItem(node.text, vscode.TreeItemCollapsibleState.None);
      item.iconPath = new vscode.ThemeIcon('warning');
      item.contextValue = 'note';
      item.tooltip = 'Clique para remover esta nota';
      item.command = { command: 'branchDiffReview.removeNote', title: 'Remover nota', arguments: [node] };
      return item;
    }

    const f = node.file;
    const reviewed = this.isReviewed(f.path, sig(f));
    const notes = this.getNotes(f.path) || [];
    const item = new vscode.TreeItem(
      node.name,
      notes.length ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.None
    );
    item.id = 'file:' + f.path;
    item.resourceUri = vscode.Uri.file(path.join(this.dir, f.path));
    item.checkboxState = reviewed
      ? vscode.TreeItemCheckboxState.Checked
      : vscode.TreeItemCheckboxState.Unchecked;

    const flagCount = Object.values(f.flags).reduce((a, b) => a + b, 0);
    let desc = `+${f.additions} −${f.deletions}`;
    if (f.status === 'A') desc = 'novo · ' + desc;
    else if (f.status === 'D') desc = 'removido';
    else if (f.status === 'R') desc = 'renomeado · ' + desc;
    if (flagCount) desc += `  ⚠${flagCount}`;
    if (f.binary) desc += '  (bin)';
    item.description = desc;

    item.contextValue = 'file';
    item.command = { command: 'branchDiffReview.openDiff', title: 'Abrir diff', arguments: [node] };

    const md = new vscode.MarkdownString();
    md.appendMarkdown(`**${f.path}**\n\n`);
    md.appendMarkdown(`Status: ${f.status} · +${f.additions} / −${f.deletions}\n\n`);
    if (flagCount) {
      const parts = Object.entries(f.flags).map(([k, v]) => `\`${k}\` ×${v}`);
      md.appendMarkdown(`⚠ Encontrado nas linhas adicionadas: ${parts.join(', ')}\n\n`);
    }
    if (notes.length) md.appendMarkdown(`📝 ${notes.length} nota(s)`);
    item.tooltip = md;
    return item;
  }
}

module.exports = { DiffProvider, sig };
