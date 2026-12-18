const { execFile } = require('child_process');
const { promisify } = require('util');
const execFileAsync = promisify(execFile);

async function run(cwd, args) {
  const { stdout } = await execFileAsync('git', args, { cwd, maxBuffer: 64 * 1024 * 1024 });
  return stdout;
}

async function currentBranch(cwd) {
  return (await run(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
}

async function listBranches(cwd) {
  const raw = await run(cwd, ['branch', '-a', '--format=%(refname:short)']);
  return raw.split('\n').map((s) => s.trim()).filter(Boolean);
}

async function mergeBase(cwd, baseRef) {
  return (await run(cwd, ['merge-base', baseRef, 'HEAD'])).trim();
}

// Uma única chamada de diff resolve tudo: lista de arquivos, status,
// +adiciones/-deleções, renames e as flags (console.log/TODO/etc).
// Compara o merge-base (base "..." de PR) com a working tree, então inclui
// alterações ainda não commitadas — exatamente o que você quer revisar antes da PR.
async function collectChanges(cwd, baseRef, flagPatterns) {
  const base = await mergeBase(cwd, baseRef);
  const out = await run(cwd, [
    '-c', 'core.quotepath=false',
    'diff', '-M', '--unified=0', base
  ]);

  const files = [];
  let cur = null;
  const push = () => { if (cur && cur.path) files.push(cur); cur = null; };

  for (const line of out.split('\n')) {
    if (line.startsWith('diff --git ')) {
      push();
      cur = { path: null, oldPath: null, status: 'M', additions: 0, deletions: 0, binary: false, flags: {} };
      continue;
    }
    if (!cur) continue;

    if (line.startsWith('new file mode')) { cur.status = 'A'; continue; }
    if (line.startsWith('deleted file mode')) { cur.status = 'D'; continue; }
    if (line.startsWith('rename from ')) { cur.oldPath = line.slice(12).trim(); continue; }
    if (line.startsWith('rename to ')) { cur.path = line.slice(10).trim(); cur.status = 'R'; continue; }
    if (line.startsWith('Binary files')) { cur.binary = true; continue; }

    if (line.startsWith('--- ')) {
      const p = line.slice(4).trim();
      if (p.startsWith('a/') && cur.status === 'D' && !cur.path) cur.path = p.slice(2);
      continue;
    }
    if (line.startsWith('+++ ')) {
      const p = line.slice(4).trim();
      if (p !== '/dev/null' && p.startsWith('b/') && !cur.path) cur.path = p.slice(2);
      continue;
    }
    if (line.startsWith('@@')) continue;

    if (line.startsWith('+')) {
      cur.additions++;
      const content = line.slice(1);
      for (const pat of flagPatterns) {
        if (content.includes(pat)) cur.flags[pat] = (cur.flags[pat] || 0) + 1;
      }
      continue;
    }
    if (line.startsWith('-')) { cur.deletions++; continue; }
  }
  push();
  return { base, files };
}

async function prUrl(cwd, baseRef, branch) {
  let remote;
  try { remote = (await run(cwd, ['remote', 'get-url', 'origin'])).trim(); }
  catch { return null; }
  const m = remote.match(/github\.com[:/](.+?)(?:\.git)?$/i);
  if (!m) return null;
  const base = baseRef.replace(/^origin\//, '');
  return `https://github.com/${m[1]}/compare/${encodeURIComponent(base)}...${encodeURIComponent(branch)}?expand=1`;
}

module.exports = { run, currentBranch, listBranches, mergeBase, collectChanges, prUrl };
