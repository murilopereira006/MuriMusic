import { Link } from 'react-router';
import { LANGUAGES, useT, type Language } from '@murimusic/i18n';
import { useState } from 'react';
import { Button } from '../components/button';
import { ConfirmDialog } from '../components/confirm-dialog';
import { RadioGroup } from '../components/radio-group';
import { Switch } from '../components/switch';
import { useServices, usePreferences, useSession } from '../services';
import type { ThemeMode } from '../theme';

const THEMES: readonly ThemeMode[] = ['system', 'light', 'dark'];

export function SettingsPage() {
  const t = useT();
  const { session, preferences } = useServices();
  const view = useSession();
  const prefs = usePreferences();
  const [confirming, setConfirming] = useState(false);
  const [keepDownloads, setKeepDownloads] = useState(true);

  return (
    <section className="flex max-w-3xl flex-col gap-6 p-4">
      <h1 className="text-2xl font-bold">{t('settings.title')}</h1>

      <Link
        to="/downloads"
        className="flex min-h-11 items-center rounded-lg bg-[var(--color-surface-2)] px-4 font-semibold hover:bg-[var(--hover)]"
      >
        {t('downloads.open')}
      </Link>

      {view.status === 'signed_out' ? null : (
        <section aria-labelledby="account-heading" className="flex flex-col gap-3">
          <h2 id="account-heading" className="text-lg font-semibold">
            {t('settings.account')}
          </h2>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
            <dt className="text-[var(--color-text-muted)]">{t('settings.user')}</dt>
            <dd className="break-all">{view.username}</dd>
            <dt className="text-[var(--color-text-muted)]">{t('settings.server')}</dt>
            <dd className="break-all">{view.serverUrl}</dd>
          </dl>
          {view.status === 'active' && view.offline ? (
            <p role="status" className="text-sm text-[var(--color-text-muted)]">
              {t('settings.offlineBadge')}
            </p>
          ) : null}
          <div>
            <Button
              variant="secondary"
              onClick={() => {
                setConfirming(true);
              }}
            >
              {t('settings.logout')}
            </Button>
          </div>
        </section>
      )}

      <section aria-labelledby="appearance-heading" className="flex flex-col gap-4">
        <h2 id="appearance-heading" className="text-lg font-semibold">
          {t('settings.appearance')}
        </h2>
        <RadioGroup
          legend={t('settings.theme')}
          value={prefs.theme}
          onValueChange={(mode) => {
            preferences.setTheme(mode);
          }}
          options={THEMES.map((mode) => ({ value: mode, label: t(`theme.${mode}`) }))}
        />
        <RadioGroup
          legend={t('settings.language')}
          value={prefs.language}
          onValueChange={(language: Language) => {
            preferences.setLanguage(language);
          }}
          options={LANGUAGES.map((language) => ({
            value: language,
            label: t(`language.${language}`),
          }))}
        />
      </section>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('settings.logoutTitle')}
        description={t('settings.logoutBody')}
        confirmLabel={t('settings.logoutConfirm')}
        cancelLabel={t('common.cancel')}
        destructive
        onConfirm={() => {
          void session.logout({ keepDownloads });
        }}
      >
        <Switch
          label={t('settings.logoutKeep')}
          checked={keepDownloads}
          onCheckedChange={setKeepDownloads}
        />
      </ConfirmDialog>
    </section>
  );
}
