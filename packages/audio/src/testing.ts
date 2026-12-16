import { type PlaybackState, type QueueEntry, type Repeat } from '@murimusic/core';
import type { AudioEngine } from './audio-engine';
import { PlaybackMachine } from './playback-machine';

type Listener = (state: PlaybackState) => void;

/**
 * Deterministic in-memory engine built on PlaybackMachine. It is the test double for the native
 * engines and the engine used by the browser test harness; it is never composed into a production
 * mobile or desktop build.
 */
export class MachineAudioEngine implements AudioEngine {
  readonly commands: string[] = [];
  onCommand: ((name: string) => void) | undefined;
  commandDelay: ((name: string) => number) | undefined;
  private machine: PlaybackMachine;
  private readonly listeners = new Set<Listener>();
  private unsubscribe: () => void = () => undefined;
  private held: PlaybackState[] | null = null;

  constructor(private readonly options: { readonly seed?: number } = {}) {
    this.machine = new PlaybackMachine(options);
    this.attach();
  }

  private attach(): void {
    this.unsubscribe();
    this.unsubscribe = this.machine.subscribe((state) => {
      if (this.held !== null) this.held.push(state);
      else for (const listener of this.listeners) listener(state);
    });
  }

  holdEvents(): void {
    this.held = [];
  }

  releaseEvents(): void {
    const pending = this.held ?? [];
    this.held = null;
    for (const state of pending) for (const listener of this.listeners) listener(state);
  }

  emitPosition(positionMs: number): void {
    this.machine.reportPosition(positionMs);
  }

  /** The native process died and came back: revision restarts and events were missed. */
  simulateProcessRestart(restored: {
    currentEntryId: string;
    status: PlaybackState['status'];
    positionMs: number;
  }): void {
    const queue = this.machine.getState().queue;
    this.machine = new PlaybackMachine(this.options);
    this.attach();
    this.machine.load(queue, restored.currentEntryId, restored.positionMs);
    if (restored.status === 'playing') this.machine.play();
  }

  private async run<T>(name: string, action: () => T): Promise<T> {
    this.commands.push(name);
    this.onCommand?.(name);
    const delay = this.commandDelay?.(name) ?? 0;
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    return action();
  }

  async load(
    entries: readonly QueueEntry[],
    startEntryId: string,
    positionMs: number,
  ): Promise<void> {
    await this.run('load', () => this.machine.load(entries, startEntryId, positionMs));
  }
  async play(): Promise<void> {
    await this.run('play', () => {
      this.machine.play();
    });
  }
  async pause(): Promise<void> {
    await this.run('pause', () => {
      this.machine.pause();
    });
  }
  async stop(): Promise<void> {
    await this.run('stop', () => {
      this.machine.stop();
    });
  }
  async seek(positionMs: number): Promise<void> {
    await this.run('seek', () => {
      this.machine.seek(positionMs);
    });
  }
  async next(): Promise<void> {
    await this.run('next', () => {
      this.machine.next();
    });
  }
  async previous(): Promise<void> {
    await this.run('previous', () => {
      this.machine.previous();
    });
  }
  async setShuffle(enabled: boolean): Promise<void> {
    await this.run('setShuffle', () => {
      this.machine.setShuffle(enabled);
    });
  }
  async setRepeat(mode: Repeat): Promise<void> {
    await this.run('setRepeat', () => {
      this.machine.setRepeat(mode);
    });
  }
  async replaceQueue(entries: readonly QueueEntry[], currentEntryId: string): Promise<void> {
    await this.run('replaceQueue', () => this.machine.replaceQueue(entries, currentEntryId));
  }
  async addToEnd(entries: readonly QueueEntry[]): Promise<void> {
    await this.run('addToEnd', () => this.machine.addToEnd(entries));
  }
  async playNext(entries: readonly QueueEntry[]): Promise<void> {
    await this.run('playNext', () => this.machine.playNext(entries));
  }
  async moveEntry(entryId: string, toIndex: number): Promise<void> {
    await this.run('moveEntry', () => this.machine.move(entryId, toIndex));
  }
  async removeEntry(entryId: string): Promise<void> {
    await this.run('removeEntry', () => this.machine.remove(entryId));
  }
  async clear(): Promise<void> {
    await this.run('clear', () => {
      this.machine.clear();
    });
  }
  getState(): Promise<PlaybackState> {
    return Promise.resolve(this.machine.getState());
  }
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  async dispose(): Promise<void> {
    this.unsubscribe();
    this.listeners.clear();
    await Promise.resolve();
  }
}
