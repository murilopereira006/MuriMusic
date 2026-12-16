import { err, ok, type AppError, type Result } from '@murimusic/core';
import type { z } from 'zod';
import type { ResponseBody } from './envelope';

const INVALID: AppError = { kind: 'protocol', detail: 'invalid_response' };

/** Validates the child of the envelope against a schema; failures become a typed protocol error. */
export function parseChild<S extends z.ZodType>(
  schema: S,
  body: ResponseBody,
): Result<z.infer<S>, AppError> {
  const parsed = schema.safeParse(body);
  return parsed.success ? ok(parsed.data) : err(INVALID);
}
