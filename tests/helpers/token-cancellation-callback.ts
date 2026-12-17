import type { Sisp } from '../../src/application/sisp';
import {
  ISSUED_TOKEN,
  pendingEnrollment,
  signedEnrollmentBody,
  tokenCallbackRequest,
} from './token-enrollment-callback';

export async function activeToken(
  sisp: Sisp,
  ownerReference = 'customer-42',
  token = ISSUED_TOKEN,
): Promise<number> {
  const enrollment = await pendingEnrollment(sisp, ownerReference);

  await sisp.handlers.handleTokenCallback(
    tokenCallbackRequest(signedEnrollmentBody(enrollment, { token })),
  );

  return enrollment.id;
}
