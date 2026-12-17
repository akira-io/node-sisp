import type { ColumnSpec } from './spec';

export const TIMESTAMPS: readonly ColumnSpec[] = [
  { name: 'created_at', type: { kind: 'timestamp' } },
  { name: 'updated_at', type: { kind: 'timestamp' } },
];
