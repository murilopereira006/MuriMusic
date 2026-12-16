/**
 * Generates a small fictional music library with ID3 tags for the integration Navidrome.
 * Audio is silent, synthetic MP3 from tests/fixtures; no copyrighted material, no network.
 * Usage: bun docker/scripts/seed-music.ts <output-dir>
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { silentMp3 } from '../../tests/fixtures/audio';

export interface SeedTrack {
  readonly artist: string;
  readonly album: string;
  readonly year: number;
  readonly number: number;
  readonly title: string;
  readonly genre: string;
  readonly bitrateKbps: 128 | 192 | 256 | 320;
  readonly durationMs: number;
}

export const SEED_TRACKS: readonly SeedTrack[] = [
  {
    artist: 'Aurora Ensemble',
    album: 'Álbum de Teste',
    year: 2024,
    number: 1,
    title: 'Primeira Faixa',
    genre: 'Samba',
    bitrateKbps: 320,
    durationMs: 20_000,
  },
  {
    artist: 'Aurora Ensemble',
    album: 'Álbum de Teste',
    year: 2024,
    number: 2,
    title: 'Segunda Faixa',
    genre: 'Samba',
    bitrateKbps: 256,
    durationMs: 18_000,
  },
  {
    artist: 'Aurora Ensemble',
    album: 'Álbum de Teste',
    year: 2024,
    number: 3,
    title: 'Terceira Faixa',
    genre: 'Samba',
    bitrateKbps: 192,
    durationMs: 16_000,
  },
  {
    artist: 'Banda Fictícia & Cia',
    album: 'Disc Two Sampler',
    year: 2023,
    number: 1,
    title: 'Track 100% Café',
    genre: 'Jazz',
    bitrateKbps: 128,
    durationMs: 22_000,
  },
  {
    artist: 'Banda Fictícia & Cia',
    album: 'Disc Two Sampler',
    year: 2023,
    number: 2,
    title: 'Sem Metadados Extras',
    genre: 'Jazz',
    bitrateKbps: 192,
    durationMs: 14_000,
  },
];

const encoder = new TextEncoder();

/** ID3v2.3 text frame, UTF-16 with BOM so accents survive every reader. */
function textFrame(id: string, value: string): Uint8Array {
  const text = new Uint8Array(1 + 2 + value.length * 2);
  text[0] = 1; // UTF-16 with BOM
  text[1] = 0xff;
  text[2] = 0xfe;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    text[3 + i * 2] = code & 0xff;
    text[4 + i * 2] = code >> 8;
  }
  const frame = new Uint8Array(10 + text.length);
  frame.set(encoder.encode(id), 0);
  new DataView(frame.buffer).setUint32(4, text.length); // ID3v2.3 sizes are plain big-endian
  frame.set(text, 10);
  return frame;
}

export function id3Tag(track: SeedTrack): Uint8Array {
  const frames = [
    textFrame('TIT2', track.title),
    textFrame('TPE1', track.artist),
    textFrame('TPE2', track.artist),
    textFrame('TALB', track.album),
    textFrame('TRCK', String(track.number)),
    textFrame('TYER', String(track.year)),
    textFrame('TCON', track.genre),
  ];
  const size = frames.reduce((sum, f) => sum + f.length, 0);
  const header = new Uint8Array(10);
  header.set(encoder.encode('ID3'), 0);
  header[3] = 3; // v2.3
  // Tag size is a 28-bit synchsafe integer.
  header[6] = (size >> 21) & 0x7f;
  header[7] = (size >> 14) & 0x7f;
  header[8] = (size >> 7) & 0x7f;
  header[9] = size & 0x7f;
  const out = new Uint8Array(10 + size);
  out.set(header, 0);
  let offset = 10;
  for (const frame of frames) {
    out.set(frame, offset);
    offset += frame.length;
  }
  return out;
}

export function buildMp3(track: SeedTrack): Uint8Array {
  const audio = silentMp3({
    bitrateKbps: track.bitrateKbps,
    durationMs: track.durationMs,
  }).subarray(10);
  const tag = id3Tag(track);
  const out = new Uint8Array(tag.length + audio.length);
  out.set(tag, 0);
  out.set(audio, tag.length);
  return out;
}

const safe = (name: string): string => name.replace(/[^\p{L}\p{N} _-]/gu, '').trim();

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = process.argv[2];
  if (root === undefined) {
    console.error('Usage: seed-music.ts <output-dir>');
    process.exit(2);
  }
  for (const track of SEED_TRACKS) {
    const dir = join(root, safe(track.artist), safe(track.album));
    mkdirSync(dir, { recursive: true });
    const file = `${String(track.number).padStart(2, '0')} - ${safe(track.title)}.mp3`;
    writeFileSync(join(dir, file), buildMp3(track));
  }
  console.log(`Seeded ${String(SEED_TRACKS.length)} fictional tracks in ${root}`);
}
