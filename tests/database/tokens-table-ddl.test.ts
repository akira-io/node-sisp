import knexFactory from 'knex';
import { describe, expect, it } from 'vitest';
import { indexName, MYSQL_IDENTIFIER_LIMIT } from '../../src/infrastructure/storage/index-naming';
import { defineTokensTable } from '../../src/infrastructure/storage/knex/migrations/create-tokens-table';

const LONG_TABLE = `tenant_${'x'.repeat(50)}_sisp_tokens`;

function ddl(client: string, tableName: string): string {
  const db = knexFactory({ client });

  return db.schema
    .createTable(tableName, (table) => defineTokensTable(table, tableName, client === 'mysql2'))
    .toString();
}

describe('the sisp_tokens DDL', () => {
  it('gives activated_at and cancelled_at the datetime type of created_at on MySQL', () => {
    const sql = ddl('mysql2', 'sisp_tokens');

    expect(sql).toContain('`activated_at` datetime null');
    expect(sql).toContain('`cancelled_at` datetime null');
    expect(sql).toContain('`created_at` datetime');
  });

  it('names the owner_reference index within the MySQL identifier limit', () => {
    const name = indexName(LONG_TABLE, ['owner_reference'], MYSQL_IDENTIFIER_LIMIT);

    expect(name.length).toBeLessThanOrEqual(MYSQL_IDENTIFIER_LIMIT);
    expect(ddl('mysql2', LONG_TABLE)).toContain(`add index \`${name}\`(\`owner_reference\`)`);
  });

  it('names the owner_reference index explicitly on the other dialects', () => {
    expect(ddl('pg', 'sisp_tokens')).toContain(
      'create index "sisp_tokens_owner_reference_index" on "sisp_tokens" ("owner_reference")',
    );
  });
});
