import { expect, it } from 'vitest';
import {
  isReversalCallback,
  isTotalReversalCallback,
} from '../../src/domain/value-objects/is-reversal-callback';

it.each([
  ['10', '1', false, true],
  ['10', '4', true, true],
  ['?', '', false, true],
  ['6', '4', true, true],
  ['6', '8', true, true],
  ['8', '1', true, false],
  ['P', '2', true, false],
] as const)('classifies callback type %s and operation %s', (messageType, transactionCode, transactionCodeProvided, expected) => {
  expect(isReversalCallback({ messageType, transactionCode, transactionCodeProvided })).toBe(
    expected,
  );
});

it.each([
  ['10', '4', true, true],
  ['10', '', false, true],
  ['10', '1', true, false],
  ['10', '8', true, false],
  ['?', '8', true, false],
  ['6', '4', true, false],
  ['8', '4', true, false],
] as const)('classifies type %s under operation %s (sent: %s) as total reversal: %s', (messageType, transactionCode, transactionCodeProvided, expected) => {
  expect(isTotalReversalCallback({ messageType, transactionCode, transactionCodeProvided })).toBe(
    expected,
  );
});
