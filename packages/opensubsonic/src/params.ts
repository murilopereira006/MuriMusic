export type ParamValue = string | number | boolean | readonly (string | number)[] | undefined;
export type ParamList = readonly (readonly [name: string, value: ParamValue])[];

/**
 * Builds wire parameters. Arrays become repeated keys (`id=a&id=b`), never JSON or CSV, and values
 * are encoded exactly once by URLSearchParams.
 */
export function buildParams(list: ParamList): URLSearchParams {
  const params = new URLSearchParams();
  for (const [name, value] of list) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value as readonly (string | number)[]) params.append(name, String(item));
    } else {
      params.append(name, String(value));
    }
  }
  return params;
}
