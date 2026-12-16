import type { ptBR } from './pt-BR';

export const en = {
  'app.name': 'Muri Music',
  'nav.home': 'Home',
  'nav.search': 'Search',
  'nav.library': 'Library',
  'nav.settings': 'Settings',
  'a11y.skipToContent': 'Skip to content',
  'nav.main': 'Main navigation',
  'tracks.count_one': '{{count}} track',
  'tracks.count_other': '{{count}} tracks',
} as const satisfies Record<keyof typeof ptBR, string>;
