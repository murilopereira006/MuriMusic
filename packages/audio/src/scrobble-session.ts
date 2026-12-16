const MAX_THRESHOLD_MS = 4 * 60 * 1000;

/** A scrobble counts after min(50% of the duration, 4 minutes) of effective listening. */
export function scrobbleThresholdMs(durationMs: number | undefined): number {
  if (durationMs === undefined || durationMs <= 0) return MAX_THRESHOLD_MS;
  return Math.min(Math.ceil(durationMs / 2), MAX_THRESHOLD_MS);
}

export interface ScrobbleSubmission {
  readonly trackId: string;
  /** Epoch ms of the start of the listening (used as the original `time`). */
  readonly listenedAtMs: number;
}

export interface ScrobbleEvent {
  /** True exactly once, when playback starts for the first time. */
  readonly nowPlaying: boolean;
  readonly submit?: ScrobbleSubmission;
}

/**
 * Tracks the effective listening time of one play of one queue entry. Time only accrues while
 * playing, so seeking, pausing and source switches neither add time nor reset the session, and
 * the submission can happen at most once.
 */
export class ScrobbleSession {
  private accruedMs = 0;
  private playingSince: number | null = null;
  private startedAtMs: number | null = null;
  private submitted = false;
  private readonly thresholdMs: number;

  constructor(
    private readonly track: { readonly trackId: string; readonly durationMs?: number | undefined },
  ) {
    this.thresholdMs = scrobbleThresholdMs(track.durationMs);
  }

  play(nowMs: number): ScrobbleEvent {
    if (this.playingSince !== null) return this.accrue(nowMs, true);
    const first = this.startedAtMs === null;
    this.startedAtMs ??= nowMs;
    this.playingSince = nowMs;
    return { nowPlaying: first };
  }

  pause(nowMs: number): ScrobbleEvent {
    const event = this.accrue(nowMs, false);
    this.playingSince = null;
    return event;
  }

  tick(nowMs: number): ScrobbleEvent {
    return this.accrue(nowMs, true);
  }

  /** Seeking never contributes listening time; kept explicit so callers document the intent. */
  seek(): void {
    // intentionally empty: elapsed playing time is measured by the clock, not by the position
  }

  private accrue(nowMs: number, keepPlaying: boolean): ScrobbleEvent {
    if (this.playingSince === null) return { nowPlaying: false };
    this.accruedMs += Math.max(0, nowMs - this.playingSince);
    this.playingSince = keepPlaying ? nowMs : null;
    if (!this.submitted && this.startedAtMs !== null && this.accruedMs >= this.thresholdMs) {
      this.submitted = true;
      return {
        nowPlaying: false,
        submit: { trackId: this.track.trackId, listenedAtMs: this.startedAtMs },
      };
    }
    return { nowPlaying: false };
  }
}
