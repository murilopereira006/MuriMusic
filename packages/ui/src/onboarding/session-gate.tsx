import type { ReactNode } from 'react';
import { useSession } from '../services';
import { OnboardingPage } from './onboarding-page';

/** Shows the app only for a known account; otherwise onboarding (or re-authentication). */
export function SessionGate({ children }: { readonly children: ReactNode }) {
  const view = useSession();
  if (view.status === 'signed_out') return <OnboardingPage />;
  if (view.status === 'reauth_required') {
    return <OnboardingPage reauth={{ serverUrl: view.serverUrl, username: view.username }} />;
  }
  return <>{children}</>;
}
