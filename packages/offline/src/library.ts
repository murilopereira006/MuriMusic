import {
  compact,
  err,
  ok,
  type AccountScope,
  type AppError,
  type Lyrics,
  type Result,
  type Track,
} from '@murimusic/core';
import {
  loadVersioned,
  saveVersioned,
  scopeDirName,
  type LocalStore,
  type VersionedSpec,
} from '@murimusic/storage';
import { z } from 'zod';
import type { MediaFilesPort } from './media-files';
import type { MediaManifest } from './manifest';

const trackSchema = z.object({
  id: z.string(),
  title: z.string(),
  artist: z.string(),
  album: z.string().optional(),
  albumId: z.string().optional(),
  artistId: z.string().optional(),
  coverArt: z.string().optional(),
  durationMs: z.number().optional(),
  bitrateKbps: z.number().optional(),
  contentType: z.string().optional(),
  trackNumber: z.number().optional(),
  discNumber: z.number().optional(),
  genre: z.string().optional(),
});
const lyricsSchema = z.object({
  synced: z.boolean(),
  lang: z.string(),
  lines: z.array(z.object({ startMs: z.number().optional(), text: z.string() })),
});
const documentSchema = z.object({
  tracks: z.array(trackSchema),
  lyrics: z.record(z.string(), lyricsSchema),
  covers: z.record(z.string(), z.string()),
});
type Document = z.infer<typeof documentSchema>;
const SPEC: VersionedSpec<Document> = { currentVersion: 1, schema: documentSchema, migrations: {} };

export interface OfflineAlbum {
  readonly albumId: string;
  readonly name: string;
  readonly artist: string;
  readonly trackCount: number;
  readonly coverArt?: string;
}

export interface OfflineLibraryDeps {
  readonly store: LocalStore;
  readonly scope: AccountScope;
  readonly files: MediaFilesPort;
  readonly dir: string;
  readonly newId?: () => string;
}

const MAX_RESULTS = 200;

/** Lower-case, accent-free form used for matching. */
export function normalizeText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function toTrack(raw: z.infer<typeof trackSchema>): Track {
  const { id, title, artist, ...rest } = raw;
  return { id, title, artist, ...compact(rest) };
}

/** Metadata, lyrics and covers of downloaded media, so that browsing and search work offline. */
export class OfflineLibrary {
  private constructor(
    private readonly deps: OfflineLibraryDeps,
    private readonly storeKey: string,
    private readonly trackMap: Map<string, Track>,
    private readonly lyricsMap: Map<string, Lyrics>,
    private readonly coverMap: Map<string, string>,
  ) {}

  static async open(deps: OfflineLibraryDeps): Promise<Result<OfflineLibrary, AppError>> {
    const storeKey = `library-${await scopeDirName(deps.scope)}`;
    const loaded = await loadVersioned(deps.store, storeKey, SPEC);
    if (!loaded.ok) return err(loaded.error);
    const doc = loaded.value ?? { tracks: [], lyrics: {}, covers: {} };
    return ok(
      new OfflineLibrary(
        deps,
        storeKey,
        new Map(doc.tracks.map((t) => [t.id, toTrack(t)])),
        new Map(
          Object.entries(doc.lyrics).map(([id, l]) => [
            id,
            {
              synced: l.synced,
              lang: l.lang,
              lines: l.lines.map((line) => ({
                text: line.text,
                ...compact({ startMs: line.startMs }),
              })),
            },
          ]),
        ),
        new Map(Object.entries(doc.covers)),
      ),
    );
  }

  async upsertTracks(tracks: readonly Track[]): Promise<void> {
    for (const track of tracks) this.trackMap.set(track.id, track);
    await this.save();
  }

  async setLyrics(trackId: string, lyrics: Lyrics): Promise<void> {
    this.lyricsMap.set(trackId, lyrics);
    await this.save();
  }

  lyricsOf(trackId: string): Lyrics | null {
    return this.lyricsMap.get(trackId) ?? null;
  }

  async saveCover(coverArtId: string, bytes: Uint8Array): Promise<void> {
    const fileName = `${this.deps.newId?.() ?? crypto.randomUUID()}.img`;
    const sink = await this.deps.files.open(`${this.deps.dir}/${fileName}`, 'truncate');
    await sink.write(bytes);
    await sink.close();
    const previous = this.coverMap.get(coverArtId);
    this.coverMap.set(coverArtId, fileName);
    await this.save();
    if (previous !== undefined && previous !== fileName) {
      await this.deps.files.remove(`${this.deps.dir}/${previous}`);
    }
  }

  coverPath(coverArtId: string): string | null {
    const fileName = this.coverMap.get(coverArtId);
    return fileName === undefined ? null : `${this.deps.dir}/${fileName}`;
  }

  /** Tracks with metadata whose audio is present in the manifest. */
  tracks(manifest: MediaManifest): Track[] {
    const downloaded = new Set(manifest.list().map((a) => a.trackId));
    return [...this.trackMap.values()].filter((t) => downloaded.has(t.id));
  }

  albums(manifest: MediaManifest): OfflineAlbum[] {
    const byAlbum = new Map<string, OfflineAlbum>();
    for (const track of this.tracks(manifest)) {
      if (track.albumId === undefined) continue;
      const existing = byAlbum.get(track.albumId);
      byAlbum.set(track.albumId, {
        albumId: track.albumId,
        name: track.album ?? existing?.name ?? track.albumId,
        artist: existing?.artist ?? track.artist,
        trackCount: (existing?.trackCount ?? 0) + 1,
        ...compact({ coverArt: existing?.coverArt ?? track.coverArt }),
      });
    }
    return [...byAlbum.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  artists(manifest: MediaManifest): string[] {
    return [...new Set(this.tracks(manifest).map((t) => t.artist))].sort((a, b) =>
      a.localeCompare(b),
    );
  }

  /** Every query token must appear in title, artist or album. Title prefixes rank first. */
  search(query: string, manifest: MediaManifest): Track[] {
    const tokens = normalizeText(query)
      .split(/\s+/)
      .filter((t) => t.length > 0);
    if (tokens.length === 0) return [];
    const scored: { track: Track; rank: number }[] = [];
    for (const track of this.tracks(manifest)) {
      const title = normalizeText(track.title);
      const haystack = `${title} ${normalizeText(track.artist)} ${normalizeText(track.album ?? '')}`;
      if (!tokens.every((t) => haystack.includes(t))) continue;
      const first = tokens[0] ?? '';
      scored.push({ track, rank: title.startsWith(first) ? 0 : title.includes(first) ? 1 : 2 });
    }
    return scored
      .sort((a, b) => a.rank - b.rank || a.track.title.localeCompare(b.track.title))
      .slice(0, MAX_RESULTS)
      .map((s) => s.track);
  }

  /** Drops metadata, lyrics and covers that no downloaded track uses any more. */
  async prune(manifest: MediaManifest): Promise<void> {
    const downloaded = new Set(manifest.list().map((a) => a.trackId));
    for (const id of [...this.trackMap.keys()]) if (!downloaded.has(id)) this.trackMap.delete(id);
    for (const id of [...this.lyricsMap.keys()]) if (!downloaded.has(id)) this.lyricsMap.delete(id);
    const usedCovers = new Set([...this.trackMap.values()].map((t) => t.coverArt));
    for (const [coverId, fileName] of [...this.coverMap]) {
      if (usedCovers.has(coverId)) continue;
      this.coverMap.delete(coverId);
      await this.deps.files.remove(`${this.deps.dir}/${fileName}`);
    }
    await this.save();
  }

  private async save(): Promise<void> {
    const saved = await saveVersioned(this.deps.store, this.storeKey, SPEC, {
      tracks: [...this.trackMap.values()].map((t) => ({ ...t })),
      lyrics: Object.fromEntries(
        [...this.lyricsMap].map(([id, l]) => [
          id,
          { ...l, lines: l.lines.map((line) => ({ ...line })) },
        ]),
      ),
      covers: Object.fromEntries(this.coverMap),
    });
    if (!saved.ok) throw new Error('library write failed');
  }
}
