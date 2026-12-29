import { z } from 'zod';
import { type Identifier } from './types';

const name = z.string().regex(/^[a-zA-Z0-9_-]+$/, 'Use letters, digits, underscores or hyphens');
export const identifier = z.object({ key: name.min(2).max(64) });
const decimal = z.union([
  z.number(),
  z.string().max(128).regex(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/),
]).refine(v => Number.isFinite(Number(v)), 'Expected a finite decimal').transform(String);

export const fieldSchema = z.discriminatedUnion('type', [
  identifier.extend({
    type: z.literal('single_line_text_field'),
    value: z.string().max(65536).refine(v => !!v.trim() && !/[\r\n\0]/.test(v), 'Expected single-line text'),
  }).strict(),
  identifier.extend({ type: z.literal('number_decimal'), value: decimal }).strict(),
]);

export function uniqueKeys(items: Identifier[]) {
  return new Set(items.map(f => f.key)).size === items.length;
}

export const fieldsSchema = z.array(fieldSchema).max(100).refine(uniqueKeys, 'Duplicate key');

export const changesSchema = z.object({
  set: fieldsSchema,
  remove: z.array(identifier.strict()).max(100),
}).strict().refine(({ set, remove }) => uniqueKeys([...set, ...remove]), 'Duplicate key');
