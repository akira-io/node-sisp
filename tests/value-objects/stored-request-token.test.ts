import { describe, expect, it } from 'vitest';
import { storedRequestToken } from '../../src/domain/value-objects/stored-request-token';

describe('storedRequestToken', () => {
  it('returns the token kept on the stored request', () => {
    expect(storedRequestToken({ token: 'card-token' })).toBe('card-token');
  });

  it.each([
    null,
    'token',
    {},
    { token: 42 },
    { token: null },
  ])('returns an empty token when the stored request %j carries none', (payload) => {
    expect(storedRequestToken(payload)).toBe('');
  });
});
