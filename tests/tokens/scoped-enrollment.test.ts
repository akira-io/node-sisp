import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Sisp } from '../../src';
import { TokenEnrollmentCredentialsError } from '../../src';
import {
  createTokenSisp,
  TOKEN_POS_AUT_CODE,
  TOKEN_POS_ID,
} from '../helpers/token-enrollment-callback';

let sisp: Sisp;

beforeEach(async () => {
  sisp = await createTokenSisp();
});

afterEach(async () => {
  await sisp.destroy();
});

describe('enrolling through forCredentials', () => {
  it('refuses credentials other than the defaults and writes no row', async () => {
    const scoped = sisp.forCredentials({ posId: '70001', posAutCode: 'MERCHANT_TWO_CODE' });

    await expect(
      scoped.tokens.enroll({ ownerReference: 'customer-42', minimumAmount: '1.00' }),
    ).rejects.toBeInstanceOf(TokenEnrollmentCredentialsError);
    expect(await scoped.tokens.listByOwner('customer-42')).toEqual([]);
  });

  it('refuses a different authorization code on the default point of sale', async () => {
    const scoped = sisp.forCredentials({ posAutCode: 'OTHER_CODE' });

    await expect(
      scoped.tokens.enroll({ ownerReference: 'customer-42', minimumAmount: '1.00' }),
    ).rejects.toBeInstanceOf(TokenEnrollmentCredentialsError);
  });

  it('enrolls with credentials equal to the defaults', async () => {
    const scoped = sisp.forCredentials({ posId: TOKEN_POS_ID, posAutCode: TOKEN_POS_AUT_CODE });

    await scoped.tokens.enroll({ ownerReference: 'customer-42', minimumAmount: '1.00' });

    expect(await scoped.tokens.listByOwner('customer-42')).toHaveLength(1);
  });
});
