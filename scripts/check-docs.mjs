/**
 * Validates AGENTS.md and docs/ against the repository:
 *   1. every documented path exists (files and directories; globs are skipped)
 *   2. every documented #id and .class is actually produced by index.html, popout.html,
 *      the stylesheets or the modules
 *   3. table `status` cells use the legend from docs/README.md
 *   4. no `.cursor/` references survive anywhere in the docs
 *   5. docs/architecture-map.md lists exactly the @module / @css headers on disk
 *   6. with --staged, a newly added js module must carry an @module header or be named
 *      in the docs (pre-commit runs this mode)
 *
 * Run: node scripts/check-docs.mjs [--staged]
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

const AGENTS = 'AGENTS.md';
const DOCS_DIR = path.join(ROOT, 'docs');
const MAP_FILE = 'docs/architecture-map.md';
const GENERATED = new Set([MAP_FILE, 'docs/code-manifest.json', 'docs/tools-list.json']);
const REQUIRED = [
    AGENTS,
    'docs/README.md',
    'docs/architecture.md',
    'docs/surfaces.md',
    'docs/notes.md',
    'docs/managers.md',
    'docs/design-system.md',
    MAP_FILE
];
const STATUSES = new Set(['locked', 'stable', 'in flux']);

const errors = [];
const warnings = [];
const staged = process.argv.includes('--staged');

function read(rel) {
    return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function exists(rel) {
    return fs.existsSync(path.join(ROOT, rel));
}

function walkJs(dir, relPrefix = '') {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === 'node_modules') continue;
        const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        const abs = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            out.push(...walkJs(abs, rel));
            continue;
        }
        if (entry.name.endsWith('.js')) out.push({ rel: `js/${rel}`, abs });
    }
    return out;
}

function docFiles() {
    if (!fs.existsSync(DOCS_DIR)) return [AGENTS];
    const list = fs.readdirSync(DOCS_DIR)
        .filter((name) => name.endsWith('.md'))
        .map((name) => `docs/${name}`)
        .filter((rel) => !GENERATED.has(rel));
    return [AGENTS, ...list];
}

/** Everything that can legitimately produce an id or a class. */
function markupCorpus() {
    const parts = [];
    for (const rel of ['index.html', 'popout.html']) {
        if (exists(rel)) parts.push(read(rel));
    }
    for (const entry of fs.readdirSync(path.join(ROOT, 'css'))) {
        if (entry.endsWith('.css')) parts.push(read(`css/${entry}`));
    }
    for (const { abs } of walkJs(path.join(ROOT, 'js'))) {
        parts.push(fs.readFileSync(abs, 'utf8'));
    }
    return parts.join('\n');
}

function checkPaths(rel, text) {
    const re = /\b(?:js|css|docs|scripts|test|api|vendor|data)\/[\w./*<>-]*/g;
    for (const raw of text.match(re) || []) {
        if (raw.includes('*') || raw.includes('<')) continue;
        const token = raw.replace(/[.,;:)\]]+$/, '');
        const target = token.endsWith('/') ? token.slice(0, -1) : token;
        const isFile = /\.\w+$/.test(target);
        if (!isFile && !token.endsWith('/')) continue;
        if (!exists(target)) errors.push(`${rel}: references "${token}" which does not exist`);
    }
}

function checkSymbols(rel, text, corpus) {
    for (const raw of text.match(/(?<![\w/\\])#[a-z][\w-]*/g) || []) {
        if (raw.endsWith('-')) continue;
        const name = raw.slice(1);
        if (!corpus.includes(name)) {
            errors.push(`${rel}: id "#${name}" is not produced by index.html, popout.html, css/ or js/`);
        }
    }
    for (const raw of text.match(/(?<![\w/.\\])\.([a-z][\w.-]*)/g) || []) {
        const name = raw.slice(1);
        if (name.includes('.') || raw.endsWith('-')) continue;
        if (!corpus.includes(name)) {
            errors.push(`${rel}: class ".${name}" is not produced by index.html, popout.html, css/ or js/`);
        }
    }
}

function checkStatusCells(rel, text) {
    let header = null;
    for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('|')) {
            header = null;
            continue;
        }
        const cells = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
        if (!header) {
            header = cells.map((c) => c.toLowerCase());
            continue;
        }
        if (cells.every((c) => /^:?-{3,}:?$/.test(c))) continue;
        const index = header.indexOf('status');
        if (index === -1) continue;
        const value = (cells[index] ?? '').replace(/[`*]/g, '').trim();
        if (!STATUSES.has(value)) {
            errors.push(`${rel}: status "${value}" is not one of locked | stable | in flux`);
        }
    }
}


const headerCache = new Map();

function parseHeader(rel, abs, tag) {
    const key = `${tag}:${rel}`;
    if (headerCache.has(key)) return headerCache.get(key);
    const head = fs.readFileSync(abs, 'utf8').slice(0, 4096);
    let value = null;
    if (new RegExp(`@${tag}\\s+\\{`).test(head)) {
        const match = head.match(new RegExp(`@${tag}\\s+(\\{.*?\\})`, 's'));
        if (match) {
            try {
                value = JSON.parse(match[1]);
            } catch {
                errors.push(`${rel}: @${tag} header is not valid JSON`);
                value = {};
            }
        }
    }
    headerCache.set(key, value);
    return value;
}

function checkMapSync() {
    const mapped = new Set();
    for (const line of read(MAP_FILE).split('\n')) {
        const match = line.match(/^\|\s*((?:js|css)\/[\w./-]+\.(?:js|css))\s*\|/);
        if (match) mapped.add(match[1]);
    }
    // Mirror what build-architecture-map.mjs emits: every stylesheet linked from
    // index.html, and every module whose @module header parses with an `owns`.
    const expected = new Set();
    for (const { rel, abs } of walkJs(path.join(ROOT, 'js'))) {
        if (parseHeader(rel, abs, 'module')?.owns) expected.add(rel);
    }
    const html = read('index.html');
    for (const match of html.matchAll(/<link\s+[^>]*href="\.\/css\/([^"?]+\.css)/g)) {
        expected.add(`css/${match[1]}`);
    }
    const missing = [...expected].filter((f) => !mapped.has(f)).sort();
    const stale = [...mapped].filter((f) => !expected.has(f)).sort();
    if (!missing.length && !stale.length) return;
    errors.push(
        `${MAP_FILE} is out of date (${missing.length} missing, ${stale.length} stale) — `
        + 'run `node scripts/build-architecture-map.mjs`'
    );
    for (const f of missing.slice(0, 5)) errors.push(`  missing from map: ${f}`);
    for (const f of stale.slice(0, 5)) errors.push(`  stale in map: ${f}`);
}

function checkStagedModules(docText) {
    let added = [];
    try {
        added = execSync('git diff --cached --name-only --diff-filter=A -z', { cwd: ROOT })
            .toString('utf8')
            .split('\0')
            .map((s) => s.trim())
            .filter((f) => f.startsWith('js/') && f.endsWith('.js') && f !== 'js/tools/registry.js');
    } catch {
        return;
    }
    for (const rel of added) {
        if (!exists(rel)) continue;
        if (parseHeader(rel, path.join(ROOT, rel), 'module')?.owns) continue;
        if (docText.includes(rel)) continue;
        errors.push(`${rel}: new module needs an @module header, or a mention in AGENTS.md / docs/`);
    }
}

function report(fileCount) {
    for (const warn of warnings) console.warn(`[check-docs] WARN: ${warn}`);
    if (errors.length) {
        for (const err of errors) console.error(`[check-docs] ${err}`);
        console.error(`[check-docs] FAILED — ${errors.length} problem(s) in AGENTS.md / docs/.`);
        process.exit(1);
    }
    console.log(`[check-docs] OK — ${fileCount} doc file(s) valid${staged ? ' (staged mode)' : ''}.`);
}

function main() {
    for (const rel of REQUIRED) {
        if (!exists(rel)) errors.push(`${rel}: required doc is missing`);
    }
    if (errors.length) return report(0);

    const files = docFiles();
    const corpus = markupCorpus();
    let docText = '';

    for (const rel of files) {
        const text = read(rel);
        docText += `${text}\n`;
        checkPaths(rel, text);
        checkSymbols(rel, text, corpus);
        checkStatusCells(rel, text);
        if (text.includes('.cursor/')) {
            errors.push(`${rel}: stale ".cursor/" reference — Cursor reads AGENTS.md, put it there`);
        }
    }

    checkMapSync();
    if (staged) checkStagedModules(docText);

    const undocumented = walkJs(path.join(ROOT, 'js'))
        .filter(({ rel, abs }) => !parseHeader(rel, abs, 'module')?.owns && !docText.includes(rel))
        .map(({ rel }) => rel);
    if (undocumented.length) {
        warnings.push(
            `${undocumented.length} module(s) have no @module header and are not named in the docs `
            + '(pre-existing debt — add the header when you touch one)'
        );
        for (const rel of undocumented.slice(0, 5)) warnings.push(`  ${rel}`);
        if (undocumented.length > 5) warnings.push(`  … and ${undocumented.length - 5} more`);
    }

    return report(files.length);
}

main();
