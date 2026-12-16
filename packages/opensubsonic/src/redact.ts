const SENSITIVE = new Set(['u', 's', 't', 'p', 'apikey', 'password', 'token', 'salt']);
const MASK = 'REDACTED';

/** Removes credentials from a URL so it is safe for logs and error reports. */
export function redactUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return '[unparseable-url]';
  }
  url.username = '';
  url.password = '';
  for (const name of [...url.searchParams.keys()]) {
    if (SENSITIVE.has(name.toLowerCase())) url.searchParams.set(name, MASK);
  }
  return url.toString();
}
