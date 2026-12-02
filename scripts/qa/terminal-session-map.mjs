#!/usr/bin/env node
// Read-only diagnostic. Never selects a tab or activates Terminal.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { homedir } from 'node:os';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TERMINAL_QUERY = `tell application "Terminal"
  set output to ""
  repeat with w in windows
    set windowId to id of w
    set tabIndex to 0
    repeat with t in tabs of w
      set tabIndex to tabIndex + 1
      set output to output & (windowId as text) & (ASCII character 31) & (tabIndex as text) & (ASCII character 31) & (tty of t as text) & linefeed
    end repeat
  end repeat
  return output
end tell`;

export function explicitSessionIds(command) {
  const tokens = command.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)?.map((s) => s.replace(/^["']|["']$/g, '')) ?? [];
  if (tokens.includes('--fork-session')) return [];
  const ids = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const inline = token.match(/^--(?:session-id|resume)=(.*)$/)?.[1];
    const value = inline ?? (['--session-id', '--resume', '-r'].includes(token) ? tokens[i + 1] : undefined);
    if (value && UUID.test(value)) ids.push(value.toLowerCase());
  }
  return [...new Set(ids)];
}

export function openTranscriptIds(lsofOutput) {
  return [...new Set(lsofOutput.split('\n').filter((line) => line.startsWith('n')).map((line) => {
    const path = line.slice(1);
    if (!path.includes('/.claude/projects/') || !path.endsWith('.jsonl')) return null;
    const id = basename(path, '.jsonl');
    return UUID.test(id) ? id.toLowerCase() : null;
  }).filter(Boolean))];
}

function run(command, args, timeout = 5000) {
  return execFileSync(command, args, { encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 4 * 1024 * 1024 });
}

function inventoryIds(root) {
  if (!existsSync(root)) return new Set();
  const ids = new Set();
  for (const project of readdirSync(root, { withFileTypes: true })) {
    if (!project.isDirectory()) continue;
    for (const entry of readdirSync(join(root, project.name), { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        const id = basename(entry.name, '.jsonl');
        if (UUID.test(id)) ids.add(id.toLowerCase());
      }
    }
  }
  return ids;
}

function processes() {
  const rows = run('/bin/ps', ['-axo', 'pid=,ppid=,tty=,lstart=,comm=']).split('\n');
  return rows.flatMap((line) => {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.+?\d{4})\s+(\S+)$/);
    if (!match || basename(match[5]) !== 'claude') return [];
    return [{ pid: Number(match[1]), ppid: Number(match[2]), tty: match[3], started: match[4] }];
  });
}

function terminalTabs() {
  // Explicit read-only Apple Event; Terminal may ask for Automation permission.
  // A tell-application event can launch a stopped app, so skip it if absent.
  try { run('/usr/bin/pgrep', ['-x', 'Terminal']); } catch { return []; }
  const output = run('/usr/bin/osascript', ['-e', TERMINAL_QUERY], 5000);
  return output.split(/\r?\n/).flatMap((line) => {
    const [windowId, tabIndex, tty] = line.trim().split('\x1f');
    return windowId && tabIndex && tty ? [{ windowId, tabIndex, tty }] : [];
  });
}

function sample(targets) {
  const tabs = terminalTabs();
  const observed = [];
  for (const process of processes()) {
    let command = '';
    let lsof = '';
    try { command = run('/bin/ps', ['-p', String(process.pid), '-o', 'command=']); } catch { /* ended */ }
    try { lsof = run('/usr/sbin/lsof', ['-nP', '-p', String(process.pid), '-F', 'n']); } catch { /* no handles/permission */ }
    const argIds = explicitSessionIds(command);
    const fileIds = openTranscriptIds(lsof);
    const ids = [...new Set([...argIds, ...fileIds])].filter((id) => targets.has(id));
    for (const id of ids) observed.push({ id, ...process, arg: argIds.includes(id), handle: fileIds.includes(id), tabs: tabs.filter((tab) => tab.tty === process.tty) });
  }
  return { observed, tabCount: tabs.length };
}

export function classify(target, observed) {
  const matches = observed.filter((row) => row.id === target);
  if (matches.length === 0) return 'zero';
  if (matches.length !== 1) return 'multiple-processes';
  if (matches[0].tty === '??') return 'no-tty';
  if (matches[0].tabs.length === 0) return 'no-tab';
  if (matches[0].tabs.length !== 1) return 'multiple-tabs';
  return matches[0].arg && matches[0].handle ? 'dual-evidence' : matches[0].arg ? 'arg-only' : 'handle-only';
}

function help() {
  process.stdout.write('Usage: node scripts/qa/terminal-session-map.mjs [--session-id UUID]\nRead-only aggregate diagnostic; may request Terminal Automation permission.\n');
}

async function main() {
  if (process.argv.includes('--help')) return help();
  const flag = process.argv.indexOf('--session-id');
  if (flag >= 0 && !UUID.test(process.argv[flag + 1] ?? '')) throw new Error('Invalid session ID');
  const targets = flag >= 0 ? new Set([process.argv[flag + 1].toLowerCase()]) : inventoryIds(join(homedir(), '.claude', 'projects'));
  let first, second;
  try {
    first = sample(targets);
    await new Promise((resolve) => setTimeout(resolve, 250));
    second = sample(targets);
  } catch (error) {
    // No raw command, path, session ID, or AppleScript error text in output.
    process.stdout.write(`status=permission-or-query-failed code=${error.code ?? 'unknown'}; no tab action taken\n`);
    process.exitCode = 2;
    return;
  }
  const counts = { zero: 0, 'multiple-processes': 0, 'no-tab': 0, 'multiple-tabs': 0, changed: 0, 'no-tty': 0, 'arg-only': 0, 'handle-only': 0, 'dual-evidence': 0 };
  const sources = { arg: 0, handle: 0, both: 0 };
  for (const target of targets) {
    const a = first.observed.filter((row) => row.id === target);
    const b = second.observed.filter((row) => row.id === target);
    const stable = (rows) => rows.map((row) => `${row.pid}:${row.started}:${row.tty}:${row.tabs.map((tab) => `${tab.windowId}:${tab.tabIndex}:${tab.tty}`).join('|')}`).sort().join(',');
    if (stable(a) !== stable(b)) counts.changed++;
    else counts[classify(target, b)]++;
    if (b.length === 1) {
      if (b[0].arg) sources.arg++;
      if (b[0].handle) sources.handle++;
      if (b[0].arg && b[0].handle) sources.both++;
    }
  }
  process.stdout.write(`targets=${targets.size} terminal_tabs=${second.tabCount} claude_processes=${processes().length} ${Object.entries(sources).map(([key, value]) => `${key}_matches=${value}`).join(' ')} ${Object.entries(counts).map(([key, value]) => `${key}=${value}`).join(' ')}\n`);
  process.stdout.write('Diagnostic candidates only. No session-to-tab product guarantee; no tab selected.\n');
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch(() => { process.stdout.write('status=diagnostic-failed; no tab action taken\n'); process.exitCode = 2; });
}
