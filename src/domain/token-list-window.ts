import { SispError } from './errors/exceptions';
import type { ListTokensOptions } from './storage-types';

export const DEFAULT_TOKEN_LIST_LIMIT = 100;
export const MAX_TOKEN_LIST_LIMIT = 500;

export interface TokenListWindow {
  limit: number;
  afterId: number;
}

export function tokenListWindow(options: ListTokensOptions = {}): TokenListWindow {
  const { limit = DEFAULT_TOKEN_LIST_LIMIT, afterId = 0 } = options;

  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_TOKEN_LIST_LIMIT) {
    throw new SispError(
      `listByOwner expects limit to be an integer between 1 and ${MAX_TOKEN_LIST_LIMIT}, received ${limit}.`,
    );
  }

  if (!Number.isInteger(afterId) || afterId < 0) {
    throw new SispError(
      `listByOwner expects afterId to be a non-negative integer, received ${afterId}.`,
    );
  }

  return { limit, afterId };
}
