export type AndroidVariant = 'debug' | 'release';

export type SigningEnv = Readonly<Record<string, string | undefined>>;

export type Signing = 'debug-key' | 'release-signed' | 'release-unsigned';

/** Release is signed only when the operator supplied the complete set of signing inputs. */
export function androidSigning(variant: AndroidVariant, env: SigningEnv): Signing {
  if (variant === 'debug') return 'debug-key';
  const complete = [
    env['MURI_KEYSTORE_PATH'],
    env['MURI_KEYSTORE_PASSWORD'],
    env['MURI_KEY_ALIAS'],
    env['MURI_KEY_PASSWORD'],
  ].every((value) => value !== undefined && value !== '');
  return complete ? 'release-signed' : 'release-unsigned';
}

export function androidTask(variant: AndroidVariant): string {
  return variant === 'debug' ? 'assembleDebug' : 'assembleRelease';
}

export function parseVariant(args: readonly string[]): AndroidVariant | null {
  const index = args.indexOf('--variant');
  const value = index === -1 ? 'debug' : args[index + 1];
  return value === 'debug' || value === 'release' ? value : null;
}

/** AltStore sideloading expects `Payload/<App>.app` zipped as an `.ipa`; signing happens on the user's side. */
export interface IpaLayout {
  readonly payloadDir: string;
  readonly appBundle: string;
  readonly ipaName: string;
}

export function ipaLayout(version: string): IpaLayout {
  return {
    payloadDir: 'Payload',
    appBundle: 'Payload/App.app',
    ipaName: `MuriMusic-${version}-unsigned.ipa`,
  };
}

export type DesktopPlatform = 'windows' | 'linux';

export function desktopPlatform(nodePlatform: string): DesktopPlatform | null {
  if (nodePlatform === 'win32') return 'windows';
  if (nodePlatform === 'linux') return 'linux';
  return null;
}

/** Bundle formats Tauri produces per OS (see tauri.conf.json `bundle.targets`). */
export function desktopBundles(platform: DesktopPlatform): readonly string[] {
  return platform === 'windows' ? ['nsis', 'msi'] : ['appimage', 'deb'];
}
