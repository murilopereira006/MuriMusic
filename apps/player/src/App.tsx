import { I18nProvider, type I18nInstance } from '@murimusic/i18n';
import type { ComponentProps } from 'react';
import { RouterProvider } from 'react-router';

type AppRouter = ComponentProps<typeof RouterProvider>['router'];

export interface AppProps {
  readonly i18n: I18nInstance;
  readonly router: AppRouter;
}

export function App({ i18n, router }: AppProps) {
  return (
    <I18nProvider i18n={i18n}>
      <RouterProvider router={router} />
    </I18nProvider>
  );
}
