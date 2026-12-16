import { I18nProvider, type I18nInstance } from '@murimusic/i18n';
import { ServicesProvider, type AppServices } from '@murimusic/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ComponentProps } from 'react';
import { RouterProvider } from 'react-router';

type AppRouter = ComponentProps<typeof RouterProvider>['router'];

export interface AppProps {
  readonly i18n: I18nInstance;
  readonly router: AppRouter;
  readonly services: AppServices;
}

export function App({ i18n, router, services }: AppProps) {
  const [queryClient] = useState(
    () =>
      new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }),
  );
  return (
    <I18nProvider i18n={i18n}>
      <ServicesProvider services={services}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </ServicesProvider>
    </I18nProvider>
  );
}
