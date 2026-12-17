import { createHmac } from 'node:crypto';

export function tokenLookupHash(key: Buffer, token: string): string {
  return createHmac('sha256', key).update(token, 'utf8').digest('hex');
}
