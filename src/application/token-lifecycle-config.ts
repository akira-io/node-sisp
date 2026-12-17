import { SispError } from '../domain/errors/exceptions';

export interface TokenLifecycleConfig {
  staleCancellationMinutes: number;
}

export const DEFAULT_TOKEN_LIFECYCLE: TokenLifecycleConfig = { staleCancellationMinutes: 30 };

export function resolveTokenLifecycle(
  overrides: Partial<TokenLifecycleConfig> | undefined,
): TokenLifecycleConfig {
  const minutes = overrides?.staleCancellationMinutes;

  if (minutes === undefined) {
    return DEFAULT_TOKEN_LIFECYCLE;
  }

  if (!Number.isInteger(minutes) || minutes < 1) {
    throw new SispError(
      `tokens.staleCancellationMinutes must be a positive integer, received ${minutes}.`,
    );
  }

  return { staleCancellationMinutes: minutes };
}
