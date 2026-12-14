// Keeps the mandatory docs in step with the code: if a folder, component
// kind or target appears without documentation, this fails.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NODE_KINDS } from '../src/simulator/engine/types';
import { COMPLIANCE_RULES } from '../src/simulator/engine/compliance';

const root = join(__dirname, '..');
const read = (file: string) => readFileSync(join(root, file), 'utf8');
const dirs = (path: string) => readdirSync(join(root, path)).filter((d) => statSync(join(root, path, d)).isDirectory() && !d.startsWith('__'));

describe('mandatory documentation', () => {
  it.each(['AGENTS.md', 'DOCS.md', 'ARCHITECTURE.md', 'UNO.md'])('%s exists and is not empty', (file) => {
    expect(existsSync(join(root, file))).toBe(true);
    expect(read(file).trim().length).toBeGreaterThan(200);
  });

  it('AGENTS.md states the core working rules and points to DOCS.md', () => {
    const agents = read('AGENTS.md');
    expect(agents).toContain('DOCS.md');
    expect(agents).toContain('ARCHITECTURE.md');
    expect(agents).toMatch(/Nunca altere nem apague um teste existente sem necessidade/);
    expect(agents).toMatch(/npm test/);
  });

  it('ARCHITECTURE.md lists every top-level folder of src/ and server/', () => {
    const arch = read('ARCHITECTURE.md');
    const missing = [...dirs('src').map((d) => `${d}/`), ...dirs('server').map((d) => `${d}/`)].filter((d) => !arch.includes(d));
    expect(missing).toEqual([]);
  });

  it('ARCHITECTURE.md lists every migration table', () => {
    const arch = read('ARCHITECTURE.md');
    const sql = readdirSync(join(root, 'server/migrations')).map((f) => read(`server/migrations/${f}`)).join('\n');
    const tables = [...sql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(\w+)/g)].map((m) => m[1]);
    expect(tables.length).toBeGreaterThan(0);
    expect(tables.filter((t) => !arch.includes(`\`${t}\``))).toEqual([]);
  });

  it('DOCS.md defines every component kind, rule and target field', () => {
    const docs = read('DOCS.md');
    const terms = [...NODE_KINDS, ...COMPLIANCE_RULES, 'p95Ms', 'minSuccessRate', 'budgetPerHour', 'warmupSec', 'durationSec'];
    expect(terms.filter((term) => !docs.includes(`\`${term}\``))).toEqual([]);
  });
});
