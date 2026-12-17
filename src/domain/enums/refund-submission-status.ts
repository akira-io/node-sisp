export const RefundSubmissionStatus = {
  NotSubmitted: 'not_submitted',
  Confirmed: 'confirmed',
} as const;

export type RefundSubmissionStatus =
  (typeof RefundSubmissionStatus)[keyof typeof RefundSubmissionStatus];
