export function storedRequestToken(payload: unknown): string {
  if (typeof payload !== 'object' || payload === null || !('token' in payload)) {
    return '';
  }

  return typeof payload.token === 'string' ? payload.token : '';
}
