import type { SispStorage, SispStorageTx } from '../../src/core/contracts/storage';

function unsupported(): never {
  throw new Error('The stub storage does not implement this operation.');
}

function repository<T>(): T {
  return new Proxy({} as object, { get: () => unsupported }) as T;
}

export function stubStorage(): SispStorage {
  const repositories = {
    transactions: repository<SispStorage['transactions']>(),
    transactionItems: repository<SispStorage['transactionItems']>(),
    transactionAttempts: repository<SispStorage['transactionAttempts']>(),
    paymentIntents: repository<SispStorage['paymentIntents']>(),
    invoices: repository<SispStorage['invoices']>(),
    transactionLogs: repository<SispStorage['transactionLogs']>(),
    blacklist: repository<SispStorage['blacklist']>(),
    rateLimits: repository<SispStorage['rateLimits']>(),
    requestMetadata: repository<SispStorage['requestMetadata']>(),
    tokens: repository<SispStorage['tokens']>(),
    tokenRequestPairs: repository<SispStorage['tokenRequestPairs']>(),
    maintenance: repository<SispStorage['maintenance']>(),
  };

  return {
    ...repositories,
    tokenCrypto: () => ({
      hasCurrentKey: () => false,
      seal: unsupported,
      open: unsupported,
      lookupKeys: () => [],
    }),
    transaction: <T>(work: (tx: SispStorageTx) => Promise<T>) => work(repositories),
    destroy: async () => {},
  };
}
