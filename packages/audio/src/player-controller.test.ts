import { describe, expect, it } from 'vitest';
import type { PlaybackState, QueueEntry, Track } from '@murimusic/core';
import { AtomicJsonStore } from '@murimusic/storage';
import { MemoryFileSystem } from '@murimusic/storage/testing';
import { PlayerController } from './player-controller';
import { MachineAudioEngine } from './testing';

const track = (id: string): Track => ({
  id,
  title: `T-${id}`,
  artist: 'A',
  durationMs: 200_000,
  coverArt: `cover:${id}`,
});
const entry = (id: string): QueueEntry => ({ entryId: `e-${id}`, track: track(id) });

function setup() {
  const fs = new MemoryFileSystem();
  const store = new AtomicJsonStore(fs, 'player');
  const engine = new MachineAudioEngine({ seed: 3 });
  let now = 1_000_000;
  const controller = new PlayerController({
    engine,
    store,
    now: () => now,
    persistIntervalMs: 5000,
  });
  return { fs, store, engine, controller, advance: (ms: number) => (now += ms) };
}

/** Lets every pending microtask (engine events, serialized commands and file writes) settle. */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('state mirroring', () => {
  it('reflects engine events and never invents state of its own', async () => {
    const { controller, engine } = setup();
    await controller.start();
    await engine.load([entry('a'), entry('b')], 'e-a', 0);
    await flush();
    expect(controller.getState().currentEntryId).toBe('e-a');
    await controller.play();
    await flush();
    expect(controller.getState().status).toBe('playing');
  });

  it('keeps its state unchanged until the engine confirms a command', async () => {
    const { controller, engine } = setup();
    await controller.start();
    await engine.load([entry('a')], 'e-a', 0);
    await flush();
    engine.holdEvents();
    await controller.play();
    expect(controller.getState().status).toBe('paused');
    engine.releaseEvents();
    await flush();
    expect(controller.getState().status).toBe('playing');
  });

  it('drops stale events but accepts a foreground snapshot even with a lower revision', async () => {
    const { controller, engine } = setup();
    await controller.start();
    await engine.load([entry('a'), entry('b')], 'e-a', 0);
    await flush();
    const stale: PlaybackState = {
      ...controller.getState(),
      status: 'error',
      revision: controller.getState().revision - 1,
    };
    controller.acceptEvent(stale);
    expect(controller.getState().status).not.toBe('error');
    engine.simulateProcessRestart({ currentEntryId: 'e-b', status: 'playing', positionMs: 9000 });
    await controller.onForeground();
    expect(controller.getState()).toMatchObject({
      currentEntryId: 'e-b',
      status: 'playing',
      positionMs: 9000,
    });
    const later: PlaybackState = {
      ...controller.getState(),
      positionMs: 10_000,
      revision: controller.getState().revision + 1,
    };
    controller.acceptEvent(later);
    expect(controller.getState().positionMs).toBe(10_000);
  });

  it('serializes commands so rapid play and pause reach the engine in order', async () => {
    const { controller, engine } = setup();
    await controller.start();
    await engine.load([entry('a')], 'e-a', 0);
    const calls: string[] = [];
    engine.onCommand = (name) => calls.push(name);
    engine.commandDelay = (name) => (name === 'play' ? 20 : 0);
    await Promise.all([controller.play(), controller.pause(), controller.play()]);
    expect(calls).toEqual(['play', 'pause', 'play']);
  });
});

describe('persistence and restore', () => {
  it('persists queue ids and metadata, never urls, when the current entry changes', async () => {
    const { controller, engine, store } = setup();
    await controller.start();
    await engine.load([entry('a'), entry('b')], 'e-a', 0);
    await flush();
    await controller.next();
    await flush();
    const saved = JSON.stringify(await store.read('player-state'));
    expect(saved).toContain('e-b');
    expect(saved).not.toMatch(/https?:|file:|apiKey|token/i);
  });

  it('throttles position persistence and flushes on pause and background', async () => {
    const { controller, engine, store, advance } = setup();
    await controller.start();
    await engine.load([entry('a')], 'e-a', 0);
    await controller.play();
    await flush();
    const position = async (): Promise<number> =>
      ((await store.read('player-state')) as { data: { positionMs: number } }).data.positionMs;
    engine.emitPosition(1000);
    await flush();
    expect(await position()).toBe(0);
    advance(6000);
    engine.emitPosition(7000);
    await flush();
    expect(await position()).toBe(7000);
    engine.emitPosition(8000);
    await flush();
    expect(await position()).toBe(7000);
    await controller.pause();
    await flush();
    expect(await position()).toBe(8000);
  });

  it('restores the queue paused, without autoplay and without hitting the network', async () => {
    const first = setup();
    await first.controller.start();
    await first.engine.load([entry('a'), entry('b'), entry('c')], 'e-b', 0);
    await first.controller.play();
    first.engine.emitPosition(33_000);
    await flush();
    await first.controller.onBackground();

    const engine2 = new MachineAudioEngine({ seed: 3 });
    const controller2 = new PlayerController({
      engine: engine2,
      store: first.store,
      now: () => 0,
      persistIntervalMs: 5000,
    });
    await controller2.start();
    await flush();
    expect(controller2.getState()).toMatchObject({
      currentEntryId: 'e-b',
      positionMs: 33_000,
      status: 'paused',
    });
    expect(controller2.getState().queue.map((e) => e.entryId)).toEqual(['e-a', 'e-b', 'e-c']);
    expect(engine2.commands).not.toContain('play');
  });

  it('starts empty when the persisted state is corrupt or from a newer version', async () => {
    const { store, controller } = setup();
    await store.writeAtomic('player-state', { version: 99, data: {} });
    await controller.start();
    expect(controller.getState().queue).toEqual([]);
    await store.writeAtomic('player-state', 'garbage');
    const other = setup();
    await other.store.writeAtomic('player-state', { version: 1, data: { queue: 'nope' } });
    await other.controller.start();
    expect(other.controller.getState().status).toBe('idle');
  });

  it('forgets the persisted queue when the player is cleared', async () => {
    const { controller, engine, store } = setup();
    await controller.start();
    await engine.load([entry('a')], 'e-a', 0);
    await flush();
    await controller.clear();
    await flush();
    expect(
      ((await store.read('player-state')) as { data: { queue: unknown[] } }).data.queue,
    ).toEqual([]);
  });
});
