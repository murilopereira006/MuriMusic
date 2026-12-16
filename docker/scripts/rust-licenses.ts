/**
 * Checks the licenses of every crate in the Tauri shell's dependency graph (run inside linux-builder).
 * Usage: cargo metadata --format-version 1 --locked | bun docker/scripts/rust-licenses.ts
 */
import { readFileSync } from 'node:fs';
import { evaluateLicense, exceptionFor } from '../../scripts/lib/licenses';

interface CratePackage {
  readonly name: string;
  readonly version: string;
  readonly license: string | null;
  readonly source: string | null;
}

/** Cargo still carries `MIT/Apache-2.0` style expressions; SPDX uses OR. */
export function normalizeCargoLicense(license: string | null): string | undefined {
  return license === null ? undefined : license.replaceAll('/', ' OR ');
}

export function auditCrates(packages: readonly CratePackage[]): string[] {
  const problems: string[] = [];
  for (const pkg of packages) {
    if (pkg.source === null) continue; // the workspace's own crate
    const license = normalizeCargoLicense(pkg.license);
    if (exceptionFor(pkg.name, license) !== undefined) continue;
    const verdict = evaluateLicense(license);
    if (verdict.status === 'rejected')
      problems.push(`${pkg.name}@${pkg.version}: ${verdict.reason}`);
  }
  return problems;
}

if (process.argv[1]?.endsWith('rust-licenses.ts') === true) {
  const raw = readFileSync(0, 'utf8');
  const metadata = JSON.parse(raw) as { packages: CratePackage[] };
  const problems = auditCrates(metadata.packages);
  console.log(`Checked ${String(metadata.packages.length)} crates.`);
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log('All crate licenses are on the allow list.');
}
