export type SqlDialect = 'postgresql' | 'mysql' | 'sqlite';

export function quoteIdentifier(identifier: string, dialect: SqlDialect): string {
  if (dialect === 'mysql') {
    return `\`${identifier.replace(/`/g, '``')}\``;
  }

  return `"${identifier.replace(/"/g, '""')}"`;
}
