import { err, ok, type AppError, type Result } from '@murimusic/core';
import {
  negotiateCapabilities,
  SubsonicClient,
  type ClientOptions,
  type HttpTransport,
} from '@murimusic/opensubsonic';
import type { Credentials } from '@murimusic/storage';
import type { SessionValidator, ValidatedSession } from './session';

export interface OpenSubsonicValidatorOptions {
  readonly transport: HttpTransport;
  readonly userAgent?: string;
  readonly sleep?: ClientOptions['sleep'];
}

/** Session validation against a real OpenSubsonic server (ping + capabilities). */
export class OpenSubsonicValidator implements SessionValidator {
  constructor(private readonly options: OpenSubsonicValidatorOptions) {}

  async validate(request: {
    readonly baseUrl: string;
    readonly credentials: Credentials;
    readonly signal?: AbortSignal;
  }): Promise<Result<ValidatedSession, AppError>> {
    const { credentials } = request;
    const client = new SubsonicClient({
      baseUrl: request.baseUrl,
      auth:
        credentials.kind === 'password'
          ? { kind: 'password', username: credentials.username, password: credentials.password }
          : { kind: 'apiKey', apiKey: credentials.apiKey },
      transport: this.options.transport,
      ...(this.options.userAgent === undefined ? {} : { userAgent: this.options.userAgent }),
      ...(this.options.sleep === undefined ? {} : { sleep: this.options.sleep }),
    });
    const capabilities = await negotiateCapabilities(
      client,
      request.signal === undefined ? {} : { signal: request.signal },
    );
    if (!capabilities.ok) return capabilities;
    const username =
      capabilities.value.username ??
      (credentials.kind === 'password' ? credentials.username : undefined);
    if (username === undefined) return err({ kind: 'protocol', detail: 'account_unidentified' });
    return ok({ username, capabilities: capabilities.value });
  }
}
