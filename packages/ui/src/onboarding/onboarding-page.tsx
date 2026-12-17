import { Brand } from '../components/brand';
import { Eye, EyeOff } from 'lucide-react';
import { IconButton } from '../components/icon-button';
import { useT } from '@murimusic/i18n';
import { useState, type SyntheticEvent } from 'react';
import { Button } from '../components/button';
import { RadioGroup } from '../components/radio-group';
import { TextField } from '../components/text-field';
import { errorMessageKey } from '../error-messages';
import { useServices, type LoginAuth } from '../services';

type Method = 'password' | 'apiKey';

export interface OnboardingPageProps {
  /** Set when a known account must sign in again (expired or revoked credentials). */
  readonly reauth?: { readonly serverUrl: string; readonly username: string };
}

export function OnboardingPage({ reauth }: OnboardingPageProps) {
  const t = useT();
  const { session } = useServices();
  const [method, setMethod] = useState<Method>('password');
  const [serverUrl, setServerUrl] = useState(reauth?.serverUrl ?? '');
  const [username, setUsername] = useState(reauth?.username ?? '');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [allowHttp, setAllowHttp] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const url = serverUrl.trim();
  const required = t('field.required');
  const missing = {
    server: url === '',
    username: method === 'password' && username.trim() === '',
    password: method === 'password' && password === '',
    apiKey: method === 'apiKey' && apiKey.trim() === '',
  };
  const fieldError = (isMissing: boolean): string | undefined =>
    submitted && isMissing ? required : undefined;

  async function handleSubmit(event: SyntheticEvent): Promise<void> {
    event.preventDefault();
    setSubmitted(true);
    setFailure(null);
    if (Object.values(missing).some(Boolean)) return;
    const auth: LoginAuth =
      method === 'password'
        ? { kind: 'password', username: username.trim(), password }
        : { kind: 'apiKey', apiKey: apiKey.trim() };
    setPending(true);
    const result = await session.login({ serverUrl: url, auth, allowInsecureHttp: allowHttp });
    setPending(false);
    if (!result.ok) setFailure(t(errorMessageKey(result.error)));
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 p-6 pt-[calc(1.5rem+var(--safe-top))]">
      <Brand />
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold">
          {reauth === undefined ? t('onboarding.title') : t('onboarding.reauthTitle')}
        </h1>
        <p className="text-[var(--color-text-muted)]">
          {reauth === undefined ? t('onboarding.subtitle') : t('onboarding.reauthSubtitle')}
        </p>
      </header>
      <form
        noValidate
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
        className="flex flex-col gap-4"
      >
        <TextField
          label={t('onboarding.server')}
          hint={t('onboarding.serverHint')}
          error={fieldError(missing.server)}
          type="url"
          inputMode="url"
          autoComplete="url"
          autoCapitalize="none"
          spellCheck={false}
          value={serverUrl}
          disabled={pending}
          onChange={(event) => {
            setServerUrl(event.target.value);
          }}
        />
        {url.toLowerCase().startsWith('http:') ? (
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input
              type="checkbox"
              checked={allowHttp}
              disabled={pending}
              onChange={(event) => {
                setAllowHttp(event.target.checked);
              }}
              className="size-5"
            />
            {t('onboarding.allowHttp')}
          </label>
        ) : null}
        <details>
          <summary className="cursor-pointer py-2 text-sm font-medium">
            {t('onboarding.method')}
          </summary>
          <RadioGroup
            legend={t('onboarding.method')}
            value={method}
            disabled={pending}
            onValueChange={(next) => {
              setVisible(false);
              setMethod(next);
            }}
            options={[
              { value: 'password', label: t('onboarding.authPassword') },
              { value: 'apiKey', label: t('onboarding.authApiKey') },
            ]}
          />
        </details>
        {method === 'password' ? (
          <>
            <TextField
              label={t('onboarding.username')}
              error={fieldError(missing.username)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={username}
              disabled={pending}
              onChange={(event) => {
                setUsername(event.target.value);
              }}
            />
            <div className="relative">
              <TextField
                label={t('onboarding.password')}
                error={fieldError(missing.password)}
                type={visible ? 'text' : 'password'}
                className="pr-12"
                autoComplete="current-password"
                value={password}
                disabled={pending}
                onChange={(event) => {
                  setPassword(event.target.value);
                }}
              />
              <IconButton
                className="absolute top-6 right-0"
                disabled={pending}
                label={t(visible ? 'auth.hide' : 'auth.show')}
                icon={
                  visible ? (
                    <EyeOff size={20} aria-hidden="true" />
                  ) : (
                    <Eye size={20} aria-hidden="true" />
                  )
                }
                onClick={() => {
                  setVisible(!visible);
                }}
              />
            </div>
          </>
        ) : (
          <TextField
            label={t('onboarding.apiKey')}
            error={fieldError(missing.apiKey)}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={apiKey}
            disabled={pending}
            onChange={(event) => {
              setApiKey(event.target.value);
            }}
          />
        )}
        {failure === null ? null : (
          <p role="alert" className="text-sm text-[var(--color-danger)]">
            {failure}
          </p>
        )}
        <Button type="submit" disabled={pending}>
          {pending ? t('onboarding.submitting') : t('onboarding.submit')}
        </Button>
      </form>
    </main>
  );
}
