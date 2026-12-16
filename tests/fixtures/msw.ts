export const SERVER_BASE_URL = 'https://music.example.test/navidrome';

/** Builds the wire URL of a REST endpoint under the fixture base URL (subpath preserved). */
export function restUrl(endpoint: string, base: string = SERVER_BASE_URL): string {
  return `${base}/rest/${endpoint}.view`;
}
