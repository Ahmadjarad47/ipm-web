// Stop hook: if this session changed things after memory was last updated,
// block once and ask Claude to save the work to memory.
const fs = require('fs'), path = require('path');
const MEM = path.join(process.env.USERPROFILE || process.env.HOME, '.claude', 'projects',
  'D--aboSobhy-OPEN-PROJECT-LOCAL-ipm-web', 'memory');
let raw = '';
process.stdin.on('data', d => raw += d).on('end', () => {
  try {
    const inp = JSON.parse(raw || '{}');
    if (inp.stop_hook_active || !inp.transcript_path) return;
    let lastWork = 0;
    for (const line of fs.readFileSync(inp.transcript_path, 'utf8').split('\n')) {
      if (!line) continue;
      let o; try { o = JSON.parse(line); } catch { continue; }
      const c = o.message && o.message.content;
      if (!Array.isArray(c)) continue;
      for (const b of c) {
        if (b.type !== 'tool_use') continue;
        const i = b.input || {};
        const isFile = /^(Edit|Write|NotebookEdit)$/.test(b.name) &&
          !String(i.file_path || '').split(String.fromCharCode(92)).join('/').includes('/memory/');
        const isOp = b.name === 'Bash' && /git (commit|push|merge)|deploy|docker (compose|build)|migrat/i.test(i.command || '');
        if (isFile || isOp) lastWork = Math.max(lastWork, Date.parse(o.timestamp) || 0);
      }
    }
    let lastMem = 0;
    for (const f of fs.readdirSync(MEM)) lastMem = Math.max(lastMem, fs.statSync(path.join(MEM, f)).mtimeMs);
    if (lastWork > lastMem) {
      process.stdout.write(JSON.stringify({ decision: 'block', reason:
        'Save this session to memory before finishing: add a short line to project_ipm-session-history.md ' +
        '(what was done and why), update project_ipm-state.md if branches/commits/deploy/untested items changed, ' +
        'update project_ipm-overview.md or project_ipm-deployment.md if structure/commands/deploy facts changed, ' +
        'and keep MEMORY.md index in sync. Write only what the code/git cannot show. Then finish.' }));
    }
  } catch { /* never block on hook errors */ }
});
