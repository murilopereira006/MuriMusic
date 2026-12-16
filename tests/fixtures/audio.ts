/**
 * Deterministic synthetic audio. Nothing here is copyrighted material: the MP3 is a stream of
 * silent MPEG-1 Layer III frames, the WAV is a generated sine tone.
 */

const MP3_BITRATE_INDEX: Readonly<Record<number, number>> = {
  32: 1,
  40: 2,
  48: 3,
  56: 4,
  64: 5,
  80: 6,
  96: 7,
  112: 8,
  128: 9,
  160: 10,
  192: 11,
  224: 12,
  256: 13,
  320: 14,
};
const MP3_SAMPLE_RATE = 44_100;
const SAMPLES_PER_FRAME = 1152;
const ID3V2_HEADER = [0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];

export interface SilentMp3Options {
  readonly bitrateKbps: number;
  readonly durationMs: number;
}

export function silentMp3({ bitrateKbps, durationMs }: SilentMp3Options): Uint8Array {
  const bitrateIndex = MP3_BITRATE_INDEX[bitrateKbps];
  if (bitrateIndex === undefined) {
    throw new Error(`Unsupported MP3 bitrate: ${String(bitrateKbps)}`);
  }
  const frameCount = Math.max(
    1,
    Math.round((durationMs / 1000) * (MP3_SAMPLE_RATE / SAMPLES_PER_FRAME)),
  );
  const chunks: Uint8Array[] = [Uint8Array.from(ID3V2_HEADER)];
  // Frame length is 144 * bitrate / sampleRate (+ padding); a remainder accumulator keeps the average exact.
  let remainder = 0;
  for (let i = 0; i < frameCount; i += 1) {
    const exact = 144 * bitrateKbps * 1000 + remainder;
    const length = Math.floor(exact / MP3_SAMPLE_RATE);
    remainder = exact - length * MP3_SAMPLE_RATE;
    const padded = remainder >= MP3_SAMPLE_RATE / 2 && length * MP3_SAMPLE_RATE < exact;
    const frame = new Uint8Array(padded ? length + 1 : length);
    if (padded) remainder -= MP3_SAMPLE_RATE;
    frame[0] = 0xff;
    frame[1] = 0xfb; // MPEG-1, Layer III, no CRC
    frame[2] = (bitrateIndex << 4) | (padded ? 0x02 : 0x00); // 44.1 kHz
    frame[3] = 0xc0; // mono
    chunks.push(frame);
  }
  return concat(chunks);
}

export function sineWav({ durationMs }: { readonly durationMs: number }): Uint8Array {
  const sampleRate = 8000;
  const samples = Math.round((durationMs / 1000) * sampleRate);
  const buffer = new ArrayBuffer(44 + samples * 2);
  const view = new DataView(buffer);
  const writeText = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeText(0, 'RIFF');
  view.setUint32(4, 36 + samples * 2, true);
  writeText(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, 'data');
  view.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i += 1) {
    view.setInt16(
      44 + i * 2,
      Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 8000),
      true,
    );
  }
  return new Uint8Array(buffer);
}

/** A FLAC stream marker with filler: only used to prove that FLAC downloads are rejected. */
export function flacStub(): Uint8Array {
  return Uint8Array.from([0x66, 0x4c, 0x61, 0x43, ...new Array<number>(64).fill(0)]);
}

/** A ZIP local file header: only used to prove that archives are rejected as audio. */
export function zipStub(): Uint8Array {
  return Uint8Array.from([0x50, 0x4b, 0x03, 0x04, ...new Array<number>(64).fill(0)]);
}

export const SUBSONIC_XML_ERROR =
  '<?xml version="1.0" encoding="UTF-8"?><subsonic-response xmlns="http://subsonic.org/restapi" status="failed" version="1.16.1"><error code="70" message="Song not found"/></subsonic-response>';

function concat(chunks: readonly Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}
