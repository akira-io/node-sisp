import type { SispTables } from '../../application/config';
import { quoteIdentifier, type SqlDialect } from './sql-identifier';

export function tokenRequestPairsBackfillSql(tables: SispTables, dialect: SqlDialect): string {
  const quote = (identifier: string) => quoteIdentifier(identifier, dialect);
  const pairs = quote(tables.tokenRequestPairs);
  const tokens = quote(tables.tokens);
  const ref = quote('merchant_ref');
  const session = quote('merchant_session');

  return [
    `INSERT INTO ${pairs} (${ref}, ${session}, ${quote('token_id')}, ${quote('created_at')})`,
    `SELECT ${quote('claimed')}.${ref}, ${quote('claimed')}.${session}, MIN(${quote('claimed')}.${quote('token_id')}), MIN(${quote('claimed')}.${quote('created_at')})`,
    'FROM (',
    `SELECT ${quote('enrollment_merchant_ref')} AS ${ref}, ${quote('enrollment_merchant_session')} AS ${session}, ${quote('id')} AS ${quote('token_id')}, ${quote('created_at')} AS ${quote('created_at')} FROM ${tokens}`,
    'UNION ALL',
    `SELECT ${quote('cancellation_merchant_ref')}, ${quote('cancellation_merchant_session')}, ${quote('id')}, ${quote('updated_at')} FROM ${tokens}`,
    `WHERE ${quote('cancellation_merchant_ref')} IS NOT NULL AND ${quote('cancellation_merchant_session')} IS NOT NULL`,
    `) ${quote('claimed')}`,
    `WHERE NOT EXISTS (SELECT 1 FROM ${pairs} ${quote('existing')} WHERE ${quote('existing')}.${ref} = ${quote('claimed')}.${ref} AND ${quote('existing')}.${session} = ${quote('claimed')}.${session})`,
    `GROUP BY ${quote('claimed')}.${ref}, ${quote('claimed')}.${session}`,
  ].join('\n');
}
