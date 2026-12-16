import { z } from 'zod';

/**
 * Wire schemas for the subset of OpenSubsonic used by the app. They are lenient on purpose:
 * unknown fields are ignored and every optional field may be absent. Ids stay strings (opaque).
 */
export const songSchema = z.looseObject({
  id: z.string(),
  title: z.string(),
  artist: z.string().optional(),
  displayArtist: z.string().optional(),
  album: z.string().optional(),
  albumId: z.string().optional(),
  artistId: z.string().optional(),
  coverArt: z.string().optional(),
  duration: z.number().optional(),
  track: z.number().optional(),
  discNumber: z.number().optional(),
  bitRate: z.number().optional(),
  contentType: z.string().optional(),
  genre: z.string().optional(),
  year: z.number().optional(),
});
export type SongDto = z.infer<typeof songSchema>;

export const albumSchema = z.looseObject({
  id: z.string(),
  name: z.string().optional(),
  title: z.string().optional(),
  artist: z.string().optional(),
  displayArtist: z.string().optional(),
  artistId: z.string().optional(),
  year: z.number().optional(),
  coverArt: z.string().optional(),
  songCount: z.number().optional(),
  duration: z.number().optional(),
  genre: z.string().optional(),
});
export type AlbumDto = z.infer<typeof albumSchema>;

export const albumWithSongsSchema = albumSchema.extend({ song: z.array(songSchema).default([]) });

export const artistSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  coverArt: z.string().optional(),
  albumCount: z.number().optional(),
});
export type ArtistDto = z.infer<typeof artistSchema>;

export const artistWithAlbumsSchema = artistSchema.extend({
  album: z.array(albumSchema).default([]),
});

export const artistsSchema = z.object({
  artists: z.looseObject({
    index: z
      .array(z.looseObject({ name: z.string(), artist: z.array(artistSchema).default([]) }))
      .default([]),
  }),
});

export const playlistSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  owner: z.string().optional(),
  public: z.boolean().optional(),
  readonly: z.boolean().optional(),
  songCount: z.number().optional(),
  changed: z.string().optional(),
  coverArt: z.string().optional(),
  validUntil: z.string().optional(),
});
export type PlaylistDto = z.infer<typeof playlistSchema>;

export const playlistWithEntriesSchema = playlistSchema.extend({
  entry: z.array(songSchema).default([]),
});
