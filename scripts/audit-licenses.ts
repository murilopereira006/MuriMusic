/** `bun run audit:licenses` — fails if any installed package is not under a permissive license. */
import { evaluateLicense, exceptionFor } from './lib/licenses';
import { installedPackages } from './lib/packages';

const root = process.cwd();
const packages = installedPackages(root).filter(
  (p) => !p.name.startsWith('@murimusic/') && p.name !== 'muri-music',
);
const rejected = packages.flatMap((p) => {
  if (exceptionFor(p.name, p.license) !== undefined) return [];
  const verdict = evaluateLicense(p.license);
  return verdict.status === 'rejected' ? [`${p.name}@${p.version}: ${verdict.reason}`] : [];
});

const byLicense = new Map<string, number>();
for (const p of packages)
  byLicense.set(p.license ?? 'UNKNOWN', (byLicense.get(p.license ?? 'UNKNOWN') ?? 0) + 1);

const excepted = packages.filter((p) => exceptionFor(p.name, p.license) !== undefined);
console.log(`Checked ${String(packages.length)} installed packages.`);
for (const [license, count] of [...byLicense].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${license}: ${String(count)}`);
}
if (rejected.length > 0) {
  console.error('\nRejected licenses:');
  for (const line of rejected) console.error(`  ${line}`);
  process.exit(1);
}
for (const p of excepted)
  console.log(`Build-time exception: ${p.name}@${p.version} (${p.license ?? ''})`);
console.log('All licenses are on the allow list.');
