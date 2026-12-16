import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = join(__dirname, '../../.github/workflows');
const workflows = readdirSync(dir).map((name) => ({
  name,
  text: readFileSync(join(dir, name), 'utf8'),
}));

describe('CI workflows', () => {
  it('include the quality gate', () => {
    expect(workflows.map((w) => w.name)).toContain('quality.yml');
  });

  it.each(workflows)('$name pins every action by commit SHA', ({ text }) => {
    const uses = [...text.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1] ?? '');
    expect(uses.length).toBeGreaterThan(0);
    for (const ref of uses) expect(ref).toMatch(/@[0-9a-f]{40}$/);
  });

  it.each(workflows)('$name is read-only and secret-free', ({ text }) => {
    expect(text).toMatch(/permissions:\s*\n\s+contents: read/);
    expect(text).not.toMatch(/contents:\s*write|id-token|secrets\./);
  });

  it.each(workflows)('$name never releases, tags, pushes or publishes', ({ text }) => {
    expect(text).not.toMatch(
      /git push|git tag|gh release|action-gh-release|npm publish|create-release/,
    );
  });

  it('keeps manual build workflows manual', () => {
    for (const w of workflows.filter((x) => x.name !== 'quality.yml')) {
      expect(w.text).toMatch(/on:\s*\n\s+workflow_dispatch:/);
      expect(w.text).not.toMatch(/pull_request|push:/);
    }
  });
});
