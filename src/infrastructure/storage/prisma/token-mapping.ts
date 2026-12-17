import type { TokenRecord } from '../../../domain/records';
import { TOKEN_TIMESTAMP_COLUMNS, tokenRecordFromRow } from '../token-row';
import type { PrismaRow } from './mapping';

const TEMPORAL_COLUMNS: readonly string[] = [...TOKEN_TIMESTAMP_COLUMNS, 'created_at'];

function camelCase(column: string): string {
  return column.replace(/_(.)/g, (_, letter: string) => letter.toUpperCase());
}

function snakeCase(field: string): string {
  return field.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

export function tokenData(values: Record<string, unknown>): PrismaRow {
  const data: PrismaRow = {};

  for (const [column, value] of Object.entries(values)) {
    data[camelCase(column)] = toPrismaValue(column, value);
  }

  return data;
}

export function mapToken(row: PrismaRow): TokenRecord {
  const snake: Record<string, unknown> = {};

  for (const [field, value] of Object.entries(row)) {
    snake[snakeCase(field)] = value;
  }

  return tokenRecordFromRow({ ...snake, limit_date: utcCalendarDate(row.limitDate) });
}

const CENTS_COLUMNS: readonly string[] = ['minimum_amount_cents', 'max_amount_cents'];

function toPrismaValue(column: string, value: unknown): unknown {
  if (typeof value === 'number' && CENTS_COLUMNS.includes(column)) {
    return BigInt(value);
  }

  if (typeof value !== 'string') {
    return value;
  }

  if (column === 'limit_date') {
    return new Date(`${value}T00:00:00.000Z`);
  }

  return TEMPORAL_COLUMNS.includes(column) ? new Date(value) : value;
}

function utcCalendarDate(value: unknown): unknown {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value;
}
