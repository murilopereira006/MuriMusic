import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { licenseOf, type PackageManifest } from './licenses';

export interface InstalledPackage {
  readonly name: string;
  readonly version: string;
  readonly license: string | undefined;
}

const readManifest = (dir: string): PackageManifest | null => {
  const file = join(dir, 'package.json');
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as PackageManifest) : null;
};

/** Every package physically installed by Bun (isolated layout: node_modules/.bun/<id>/node_modules/<name>). */
export function installedPackages(root: string): InstalledPackage[] {
  const store = join(root, 'node_modules', '.bun');
  const found = new Map<string, InstalledPackage>();
  const add = (dir: string): void => {
    const manifest = readManifest(dir);
    if (manifest?.name === undefined || manifest.version === undefined) return;
    found.set(`${manifest.name}@${manifest.version}`, {
      name: manifest.name,
      version: manifest.version,
      license: licenseOf(manifest),
    });
  };
  for (const entry of existsSync(store) ? readdirSync(store) : []) {
    const modules = join(store, entry, 'node_modules');
    if (!existsSync(modules)) continue;
    for (const name of readdirSync(modules)) {
      if (name.startsWith('.')) continue;
      if (name.startsWith('@')) {
        for (const scoped of readdirSync(join(modules, name))) add(join(modules, name, scoped));
      } else {
        add(join(modules, name));
      }
    }
  }
  return [...found.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
  );
}
