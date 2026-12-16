import { MachineAudioEngine } from '@murimusic/audio/testing';
import { PlayerController } from '@murimusic/audio';
import type { Track } from '@murimusic/core';
import { AtomicJsonStore } from '@murimusic/storage';
import { MemoryFileSystem } from '@murimusic/storage/testing';
import { describe, expect, it } from 'vitest';
import { createPlayerPort } from './player-adapter';

const t = (id: string): Track => ({ id, title: `T${id}`, artist: 'A', durationMs: 180_000 });

async function setup() {
  const engine = new MachineAudioEngine({ seed: 1 });
  const controller = new PlayerController({
    engine,
    store: new AtomicJsonStore(new MemoryFileSystem(), 'p'),
  });
  await controller.start();
  let n = 0;
  return { port: createPlayerPort(controller, () => `e${String((n += 1))}`), controller };
}

describe('createPlayerPort', () => {
  it('replaces the queue with the tracks, starts at the chosen index and plays', async () => {
    const { port, controller } = await setup();
    await port.playTracks([t('a'), t('b'), t('c')], 1);
    await controller.settled();
    const view = port.getView();
    expect(view.queue.map((e) => e.track.id)).toEqual(['a', 'b', 'c']);
    expect(view.queue.find((e) => e.entryId === view.currentEntryId)?.track.id).toBe('b');
    expect(view.status).toBe('playing');
  });

  it('gives duplicates of the same track their own queue entries', async () => {
    const { port } = await setup();
    await port.playTracks([t('a'), t('a')], 0);
    const ids = port.getView().queue.map((e) => e.entryId);
    expect(new Set(ids).size).toBe(2);
  });

  it('ignores an empty or out of range request', async () => {
    const { port } = await setup();
    await port.playTracks([], 0);
    await port.playTracks([t('a')], 5);
    expect(port.getView().queue).toEqual([]);
  });

  it('toggles between play and pause', async () => {
    const { port, controller } = await setup();
    await port.playTracks([t('a')], 0);
    await port.toggle();
    await controller.settled();
    expect(port.getView().status).toBe('paused');
    await port.toggle();
    await controller.settled();
    expect(port.getView().status).toBe('playing');
  });

  it('adds tracks to the end and plays them next with fresh entries', async () => {
    const { port, controller } = await setup();
    await port.playTracks([t('a'), t('b')], 0);
    await port.addToEnd([t('c')]);
    await port.playNext([t('d')]);
    await controller.settled();
    expect(port.getView().queue.map((e) => e.track.id)).toEqual(['a', 'd', 'b', 'c']);
  });

  it('notifies subscribers when the state changes', async () => {
    const { port, controller } = await setup();
    let calls = 0;
    port.subscribe(() => {
      calls += 1;
    });
    await port.playTracks([t('a')], 0);
    await controller.settled();
    expect(calls).toBeGreaterThan(0);
  });

  it('jumps to a queue entry keeping the queue intact', async () => {
    const { port, controller } = await setup();
    await port.playTracks([t('a'), t('b'), t('c')], 0);
    const target = port.getView().queue[2]?.entryId ?? '';
    await port.jumpTo(target);
    await controller.settled();
    const view = port.getView();
    expect(view.currentEntryId).toBe(target);
    expect(view.queue.map((e) => e.track.id)).toEqual(['a', 'b', 'c']);
    await port.jumpTo('missing');
    expect(port.getView().currentEntryId).toBe(target);
  });
});
