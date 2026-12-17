/** Keep malformed non-string JSON values intact so class-validator rejects them. */
export function trimText({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/** The list API accepts empty optional query parameters as omitted filters. */
export function emptyQueryValue({ value }: { value: unknown }): unknown {
  return value === '' ? undefined : value;
}

export function lowerUuid({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.toLowerCase() : value;
}
