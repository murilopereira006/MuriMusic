/** Helpers for tests that talk to the compose-managed Navidrome. Credentials are test-only values. */
import {
  BrowsingApi,
  FetchTransport,
  PlaylistApi,
  ScrobbleApi,
  SearchApi,
  StarredApi,
  SubsonicClient,
  parseBaseUrl,
} from '../../packages/opensubsonic/src/index';

export const BASE = process.env['NAVIDROME_URL'] ?? '';
export const USER = process.env['NAVIDROME_TEST_USER'] ?? 'muri-test';
export const PASSWORD = process.env['NAVIDROME_TEST_PASSWORD'] ?? 'test-only-not-a-secret';

export const transport = new FetchTransport();

export function clientFor(password: string = PASSWORD): SubsonicClient {
  const base = parseBaseUrl(BASE, { allowInsecureHttp: true });
  if (!base.ok) throw new Error('NAVIDROME_URL is not a valid address');
  return new SubsonicClient({
    baseUrl: base.value,
    auth: { kind: 'password', username: USER, password },
    transport,
  });
}

export function apis(client: SubsonicClient) {
  return {
    browse: new BrowsingApi(client),
    search: new SearchApi(client),
    starred: new StarredApi(client),
    playlists: new PlaylistApi(client, USER),
    scrobble: new ScrobbleApi(client),
  };
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** First start of a fresh Navidrome: create the only admin account (idempotent) then wait for the scan. */
export async function prepareServer(expectedAlbums: number): Promise<void> {
  const create = await fetch(`${BASE}/auth/createAdmin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: USER, password: PASSWORD }),
  });
  // 403 means an admin already exists from an earlier run of the same volume.
  if (!create.ok && create.status !== 403)
    throw new Error(`createAdmin failed: ${String(create.status)}`);

  const client = clientFor();
  const { browse } = apis(client);
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const groups = await browse.getArtists();
    if (groups.ok && groups.value.flatMap((g) => g.artists).length >= 2) {
      const artists = groups.value.flatMap((g) => g.artists);
      let albums = 0;
      for (const artist of artists) {
        const detail = await browse.getArtist(artist.id);
        if (detail.ok) albums += detail.value.albums.length;
      }
      if (albums >= expectedAlbums) return;
    }
    await sleep(1000);
  }
  throw new Error('The test library was not scanned in time');
}
