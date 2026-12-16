import { err, ok, type AppError, type Result } from '@murimusic/core';
import { z } from 'zod';

const envelopeSchema = z.object({
  'subsonic-response': z.looseObject({
    status: z.enum(['ok', 'failed']),
    version: z.string(),
    error: z.object({ code: z.number(), message: z.string().optional() }).optional(),
  }),
});

export type ResponseBody = Readonly<Record<string, unknown>>;

/** Maps a Subsonic error code to a typed error. The server message is intentionally dropped. */
export function mapApiError(code: number): AppError {
  switch (code) {
    case 40:
    case 44:
      return { kind: 'auth', code };
    case 41:
    case 42:
    case 43:
      return { kind: 'incompatible_auth', code };
    case 50:
      return { kind: 'permission', code };
    case 70:
      return { kind: 'not_found', code };
    default:
      return { kind: 'protocol', detail: `api_error_${String(code)}` };
  }
}

/** Parses the JSON envelope. HTTP 200 does not imply success: `status` decides. */
export function parseEnvelope(body: string): Result<ResponseBody, AppError> {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return err({ kind: 'protocol', detail: 'invalid_json' });
  }
  const parsed = envelopeSchema.safeParse(json);
  if (!parsed.success) return err({ kind: 'protocol', detail: 'invalid_envelope' });
  const response = parsed.data['subsonic-response'];
  if (response.status === 'failed') {
    return err(mapApiError(response.error?.code ?? 0));
  }
  return ok(response);
}
