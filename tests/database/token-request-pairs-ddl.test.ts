import knexFactory from 'knex';
import { describe, expect, it } from 'vitest';
import { MYSQL_IDENTIFIER_LIMIT, uniqueName } from '../../src/infrastructure/storage/index-naming';
import { defineTokenRequestPairsTable } from '../../src/infrastructure/storage/knex/migrations/create-token-request-pairs-table';

const LONG_TABLE = `tenant_${'x'.repeat(50)}_sisp_token_request_pairs`;

function ddl(client: string, tableName: string): string {
  const db = knexFactory({ client });

  return db.schema
    .createTable(tableName, (table) =>
      defineTokenRequestPairsTable(table, tableName, client === 'mysql2'),
    )
    .toString();
}

describe('the sisp_token_request_pairs DDL', () => {
  it('keeps one unique index over the merchant reference and session', () => {
    const sql = ddl('pg', 'sisp_token_request_pairs');

    expect(sql).toContain(
      'add constraint "sisp_token_request_pairs_merchant_ref_merchant_session_unique" unique ("merchant_ref", "merchant_session")',
    );
    expect(sql.match(/unique/g)).toHaveLength(2);
    expect(sql).not.toContain('references');
  });

  it('names the unique index within the MySQL identifier limit', () => {
    const name = uniqueName(
      LONG_TABLE,
      ['merchant_ref', 'merchant_session'],
      MYSQL_IDENTIFIER_LIMIT,
    );

    expect(name.length).toBeLessThanOrEqual(MYSQL_IDENTIFIER_LIMIT);
    expect(ddl('mysql2', LONG_TABLE)).toContain(
      `add unique \`${name}\`(\`merchant_ref\`, \`merchant_session\`)`,
    );
  });
});
