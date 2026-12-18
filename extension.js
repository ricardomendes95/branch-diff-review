const vscode = require('vscode');
const path = require('path');
const git = require('./git');
const { Store } = require('./store');
const { DiffProvider, sig } = require('./tree');

let store, provider, treeView, gitApi, context;
let baseRef = 'origin/develop';
let branch = '';
let currentBase = '';
let onlyTS = false;
let hideReviewed = false;
let navIndex = -1;

function cwd() {
  return vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0].uri.fsPath;
}
function cfg() { return vscode.workspace.getConfiguration('branchDiffReview'); }

function matchGlob(glob, p) {
  try {
    const esc = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('^' + esc.replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*') + '$');
    if (re.test(p)) return true;
    if (!glob.includes('/') && re.test(p.split('/').pop())) return true;
  } catch { /* ignora glob invalido */ }
  return false;
}

async function load() {
  const dir = cwd();
  if (!dir) { treeView.message = 'Abra uma pasta com repositorio Git.'; return; }
  provider.dir = dir;
  try {
    branch = await git.currentBranch(dir);
    const flagPatterns = cfg().get('flagPatterns') || [];
    const { base, files } = await git.collectChanges(dir, baseRef, flagPatterns);
    currentBase = base;

    const ignore = cfg().get('ignore') || [];
    let list = files.filter((f) => !ignore.some((g) => matchGlob(g, f.path)));
    if (onlyTS) list = list.filter((f) => /\.(ts|tsx)$/.test(f.path));
    if (hideReviewed) list = list.filter((f) => !store.isReviewed(branch, baseRef, f.path, sig(f)));

    provider.setData(list);
    navIndex = -1;
    vscode.commands.executeCommand('setContext', 'branchDiffReview.hasChanges', list.length > 0);
    updateHeader(list);
  } catch (e) {
    provider.setData([]);
    treeView.message = `Erro ao comparar com "${baseRef}": ${e.message}. Use o icone de comparar para escolher outra base.`;
  }
}

function updateHeader(list) {
  const files = list || provider.flatFiles.map((n) => n.file);
  treeView.title = `Changes Review · ${baseRef.replace(/^origin\//, '')}`;
  if (!files.length) {
    treeView.message = `Nenhuma diferenca vs ${baseRef}.`;
    treeView.badge = undefined;
    return;
  }
  const add = files.reduce((a, f) => a + f.additions, 0);
  const del = files.reduce((a, f) => a + f.deletions, 0);
  const reviewed = files.filter((f) => store.isReviewed(branch, baseRef, f.path, sig(f))).length;

  let msg = `${files.length} arquivos · +${add} \u2212${del} · ${reviewed}/${files.length} revisados`;
  const filters = [];
  if (onlyTS) filters.push('TS');
  if (hideReviewed) filters.push('oculta revisados');
  if (filters.length) msg += ` · filtros: ${filters.join(', ')}`;
  if (reviewed === files.length) msg += ' · \u2714 pronta para PR';
  treeView.message = msg;
  treeView.badge = { value: files.length - reviewed, tooltip: `${files.length - reviewed} por revisar` };
}

async function openDiff(node) {
  if (!node || node.type !== 'file') return;
  const dir = cwd();
  const f = node.file;
  const fileUri = vscode.Uri.file(path.join(dir, f.path));
  const shortBase = baseRef.replace(/^origin\//, '');
  const title = `${path.basename(f.path)} (${shortBase} \u2194 atual)`;
  const base = currentBase || (await git.mergeBase(dir, baseRef));

  if (f.status === 'A') { await vscode.commands.executeCommand('vscode.open', fileUri); return; }

  const leftPath = f.oldPath || f.path;
  const leftUri = gitApi.toGitUri(vscode.Uri.file(path.join(dir, leftPath)), base);

  if (f.status === 'D') { await vscode.commands.executeCommand('vscode.open', leftUri); return; }
  await vscode.commands.executeCommand('vscode.diff', leftUri, fileUri, title);
}

async function navigate(delta) {
  const files = provider.flatFiles;
  if (!files.length) return;
  const sel = treeView.selection[0];
  if (sel && sel.type === 'file') navIndex = files.indexOf(sel);
  navIndex = (navIndex + delta + files.length) % files.length;
  const node = files[navIndex];
  try { await treeView.reveal(node, { select: true, focus: false }); } catch { /* noop */ }
  await openDiff(node);
}

async function toggleReviewedNode(node) {
  if (!node || node.type !== 'file') return;
  const f = node.file;
  const now = store.isReviewed(branch, baseRef, f.path, sig(f));
  await store.setReviewed(branch, baseRef, f.path, sig(f), !now);
  if (hideReviewed) await load(); else { provider.refresh(); updateHeader(); }
}

function activate(ctx) {
  context = ctx;
  store = new Store(ctx.workspaceState);
  provider = new DiffProvider();
  provider.isReviewed = (p, s) => store.isReviewed(branch, baseRef, p, s);
  provider.getNotes = (p) => store.getNotes(branch, baseRef, p);

  treeView = vscode.window.createTreeView('branchDiffReview', {
    treeDataProvider: provider,
    showCollapseAll: true,
    manageCheckboxStateManually: true
  });
  ctx.subscriptions.push(treeView);

  const gitExt = vscode.extensions.getExtension('vscode.git');
  gitApi = gitExt && gitExt.exports.getAPI(1);

  baseRef = ctx.workspaceState.get('bdr:lastBase') || cfg().get('defaultBase') || 'origin/develop';

  ctx.subscriptions.push(
    treeView.onDidChangeCheckboxState(async (e) => {
      for (const [node, state] of e.items) {
        if (node.type !== 'file') continue;
        const f = node.file;
        await store.setReviewed(branch, baseRef, f.path, sig(f), state === vscode.TreeItemCheckboxState.Checked);
      }
      if (hideReviewed) await load(); else updateHeader();
    }),

    vscode.commands.registerCommand('branchDiffReview.refresh', load),

    vscode.commands.registerCommand('branchDiffReview.selectBase', async () => {
      const dir = cwd();
      if (!dir) return;
      try {
        const branches = await git.listBranches(dir);
        const pick = await vscode.window.showQuickPick(branches, {
          placeHolder: `Base atual: ${baseRef}. Escolha o ambiente/branch para comparar`
        });
        if (pick) {
          baseRef = pick;
          await ctx.workspaceState.update('bdr:lastBase', pick);
          await load();
        }
      } catch (e) { vscode.window.showErrorMessage(`Branch Diff: ${e.message}`); }
    }),

    vscode.commands.registerCommand('branchDiffReview.openDiff', openDiff),
    vscode.commands.registerCommand('branchDiffReview.openDiffSelected', () => openDiff(treeView.selection[0])),
    vscode.commands.registerCommand('branchDiffReview.nextFile', () => navigate(1)),
    vscode.commands.registerCommand('branchDiffReview.prevFile', () => navigate(-1)),
    vscode.commands.registerCommand('branchDiffReview.markReviewed', () => toggleReviewedNode(treeView.selection[0])),

    vscode.commands.registerCommand('branchDiffReview.addNote', async (node) => {
      const target = node && node.type === 'file' ? node : treeView.selection[0];
      if (!target || target.type !== 'file') return;
      const text = await vscode.window.showInputBox({ placeHolder: 'Ex: remover console.log, verificar null...' });
      if (text) { await store.addNote(branch, baseRef, target.file.path, `\u26a0 ${text}`); provider.refresh(); }
    }),

    vscode.commands.registerCommand('branchDiffReview.removeNote', async (node) => {
      if (!node || node.type !== 'note') return;
      await store.removeNote(branch, baseRef, node.filePath, node.index);
      provider.refresh();
    }),

    vscode.commands.registerCommand('branchDiffReview.toggleOnlyTS', async () => { onlyTS = !onlyTS; await load(); }),
    vscode.commands.registerCommand('branchDiffReview.toggleHideReviewed', async () => { hideReviewed = !hideReviewed; await load(); }),

    vscode.commands.registerCommand('branchDiffReview.openPr', async () => {
      const dir = cwd();
      if (!dir) return;
      const url = await git.prUrl(dir, baseRef, branch);
      if (url) vscode.env.openExternal(vscode.Uri.parse(url));
      else vscode.window.showWarningMessage('Nao consegui montar a URL da PR (remote origin nao e GitHub?).');
    })
  );

  load();
}

function deactivate() {}

module.exports = { activate, deactivate };
