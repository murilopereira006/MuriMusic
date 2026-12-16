export type ShortcutId =
  'playPause' | 'next' | 'previous' | 'seekForward' | 'seekBack' | 'search' | 'help' | 'shuffle';

export interface ShortcutEvent {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly target: {
    readonly tag: string;
    readonly role: string | null;
    readonly editable: boolean;
  };
}

const TEXT_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
/** Controls that already use Space / Enter / arrows for themselves. */
const NATIVE_ROLES = new Set([
  'button',
  'slider',
  'switch',
  'checkbox',
  'radio',
  'menuitem',
  'tab',
]);
const NATIVE_TAGS = new Set(['BUTTON', 'A', 'SUMMARY']);

/**
 * Maps a key press to an app shortcut, or null when the key belongs to whatever has focus.
 * Never fires while typing, with Ctrl/Cmd/Alt held, or on controls that handle the key natively.
 */
export function shortcutFor(event: ShortcutEvent): ShortcutId | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  const { tag, role, editable } = event.target;
  if (editable || TEXT_TAGS.has(tag)) return null;
  const onControl = NATIVE_TAGS.has(tag) || (role !== null && NATIVE_ROLES.has(role));

  switch (event.key) {
    case ' ':
      return onControl ? null : 'playPause';
    case 'ArrowRight':
      if (event.shiftKey) return 'next';
      return onControl ? null : 'seekForward';
    case 'ArrowLeft':
      if (event.shiftKey) return 'previous';
      return onControl ? null : 'seekBack';
    case '/':
      return 'search';
    case '?':
      return 'help';
    case 's':
    case 'S':
      return onControl ? null : 'shuffle';
    default:
      return null;
  }
}

export const SHORTCUT_SKIP_MS = 10_000;

export interface ShortcutHelp {
  readonly keys: string;
  readonly labelKey:
    | 'shortcuts.playPause'
    | 'shortcuts.next'
    | 'shortcuts.previous'
    | 'shortcuts.seekForward'
    | 'shortcuts.seekBack'
    | 'shortcuts.search'
    | 'shortcuts.help'
    | 'shortcuts.shuffle';
}

export const SHORTCUT_HELP: readonly ShortcutHelp[] = [
  { keys: 'Space', labelKey: 'shortcuts.playPause' },
  { keys: 'Shift + →', labelKey: 'shortcuts.next' },
  { keys: 'Shift + ←', labelKey: 'shortcuts.previous' },
  { keys: '→', labelKey: 'shortcuts.seekForward' },
  { keys: '←', labelKey: 'shortcuts.seekBack' },
  { keys: 'S', labelKey: 'shortcuts.shuffle' },
  { keys: '/', labelKey: 'shortcuts.search' },
  { keys: '?', labelKey: 'shortcuts.help' },
];
