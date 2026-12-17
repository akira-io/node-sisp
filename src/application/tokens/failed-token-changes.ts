import { TokenStatus } from '../../domain/enums/token-status';
import type { TokenChanges } from '../../domain/storage-types';

export function failedTokenChanges(enrollmentMessageId: string | null): TokenChanges {
  return {
    status: TokenStatus.Failed,
    token: null,
    token_hash: null,
    ...(enrollmentMessageId === null ? {} : { enrollment_message_id: enrollmentMessageId }),
  };
}
