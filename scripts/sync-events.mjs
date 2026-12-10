import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'events.json');
const SRC = 'https://kvsspb.ru/novosti/';
const LIMIT = 6;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

const res = await fetch(SRC, {
  headers: { 'User-Agent': UA, 'Accept-Language': 'ru-RU,ru;q=0.9' }
});
if (!res.ok) throw new Error('kvsspb.ru HTTP ' + res.status);
const html = await res.text();

const decode = (s) => s
  .replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ')
  .replace(/&laquo;/g, '«')
  .replace(/&raquo;/g, '»')
  .replace(/&amp;/g, '&')
  .replace(/&quot;/g, '"')
  .replace(/&#039;/g, "'")
  .replace(/\s+/g, ' ')
  .trim();

const items = [...html.matchAll(/<a href="(\/novosti\/[^"]+)" class="news-item[^"]*"[^>]*>([\s\S]*?)<\/a>/g)]
  .map((m) => {
    const body = m[2];
    const img = body.match(/<img src="([^"]+)"/);
    const title = body.match(/<h2[^>]*>([\s\S]*?)<\/h2>/);
    const date = body.match(/<span class="news-item__date"[^>]*>([\s\S]*?)<\/span>/);
    return {
      title: title ? decode(title[1]) : '',
      date: date ? decode(date[1]) : '',
      url: 'https://kvsspb.ru' + m[1],
      logo: img ? img[1] : ''
    };
  })
  .filter((x) => x.title && x.date)
  .slice(0, LIMIT);

if (!items.length) throw new Error('no events parsed — site markup changed?');

const gitCandidates = [
  process.env.GIT_EXE,
  'E:\\Git\\cmd\\git.exe',
  'C:\\Program Files\\Git\\cmd\\git.exe'
].filter(Boolean);
const git = gitCandidates.find((p) => existsSync(p)) || 'git';
const gitEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
const hasRepo = existsSync(path.join(ROOT, '.git'));

const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;
const same = prev && JSON.stringify(prev.items) === JSON.stringify(items);
if (same) {
  let dirty = false;
  if (hasRepo) {
    try {
      dirty = execFileSync(git, ['status', '--porcelain', '--', 'events.json'], { cwd: ROOT, env: gitEnv, encoding: 'utf8' }).trim() !== '';
    } catch { dirty = true; }
  }
  if (!dirty) {
    console.log('events: no changes');
    process.exit(0);
  }
}

writeFileSync(OUT, JSON.stringify({ updated: new Date().toISOString(), source: SRC, items }, null, 2) + '\n', 'utf8');
console.log('events: updated', items.length);

try {
  execFileSync(git, ['add', 'events.json'], { cwd: ROOT, env: gitEnv });
  execFileSync(git, ['commit', '-m', 'events: sync with kvsspb.ru'], { cwd: ROOT, env: gitEnv });
  execFileSync(git, ['push'], { cwd: ROOT, env: gitEnv });
  console.log('events: pushed');
} catch (e) {
  console.error('events: git failed —', e.message);
  process.exitCode = 1;
}
