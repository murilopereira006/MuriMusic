import { describe, expect, it } from 'vitest';
import { shortcutFor, type ShortcutEvent } from './shortcuts';

const body = { tag: 'BODY', role: null, editable: false };
const ev = (key: string, over: Partial<ShortcutEvent> = {}): ShortcutEvent => ({
  key,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  target: body,
  ...over,
});

describe('shortcutFor', () => {
  it('maps the documented keys on neutral targets', () => {
    expect(shortcutFor(ev(' '))).toBe('playPause');
    expect(shortcutFor(ev('ArrowRight'))).toBe('seekForward');
    expect(shortcutFor(ev('ArrowLeft'))).toBe('seekBack');
    expect(shortcutFor(ev('ArrowRight', { shiftKey: true }))).toBe('next');
    expect(shortcutFor(ev('ArrowLeft', { shiftKey: true }))).toBe('previous');
    expect(shortcutFor(ev('/'))).toBe('search');
    expect(shortcutFor(ev('?', { shiftKey: true }))).toBe('help');
    expect(shortcutFor(ev('s'))).toBe('shuffle');
    expect(shortcutFor(ev('x'))).toBeNull();
  });

  it('never fires while typing', () => {
    for (const tag of ['INPUT', 'TEXTAREA', 'SELECT']) {
      expect(shortcutFor(ev(' ', { target: { tag, role: null, editable: false } }))).toBeNull();
      expect(shortcutFor(ev('/', { target: { tag, role: null, editable: false } }))).toBeNull();
    }
    expect(shortcutFor(ev('s', { target: { tag: 'DIV', role: null, editable: true } }))).toBeNull();
  });

  it('leaves Space and arrows to focused controls', () => {
    const button = { tag: 'BUTTON', role: null, editable: false };
    const slider = { tag: 'SPAN', role: 'slider', editable: false };
    expect(shortcutFor(ev(' ', { target: button }))).toBeNull();
    expect(shortcutFor(ev('ArrowRight', { target: slider }))).toBeNull();
    expect(
      shortcutFor(ev('ArrowLeft', { target: { tag: 'A', role: null, editable: false } })),
    ).toBeNull();
  });

  it('still lets Shift+arrows change track from a focused control', () => {
    const button = { tag: 'BUTTON', role: null, editable: false };
    expect(shortcutFor(ev('ArrowRight', { shiftKey: true, target: button }))).toBe('next');
  });

  it('ignores browser and OS shortcuts', () => {
    expect(shortcutFor(ev('s', { ctrlKey: true }))).toBeNull();
    expect(shortcutFor(ev('/', { metaKey: true }))).toBeNull();
    expect(shortcutFor(ev('ArrowRight', { altKey: true }))).toBeNull();
  });
});
