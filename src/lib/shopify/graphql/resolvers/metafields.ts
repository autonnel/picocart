import { connection } from '../metafields';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { editFields, FieldError, readFields } from '@/lib/metafields/store';
import { hasValue, owners, type Field, type Identifier } from '@/lib/metafields/types';
import { fieldSchema, identifier, uniqueKeys } from '@/lib/metafields/validation';
import { decodeGid, gidType } from '../gid';
import type { GraphqlVariables } from '../router';

const ownerId = z.string().max(256).refine(id =>
  owners.some(type => id === 'gid://shopify/' + type + '/' + decodeGid(id)) && /^[\w-]+$/.test(decodeGid(id)), 'Invalid owner GID');

export async function resolveMetafields(vars: GraphqlVariables) {
  const gid = ownerId.parse(vars.ownerId ?? vars.id);
  const owner = z.enum(owners).parse(gidType(gid));
  const row = await readFields(owner, decodeGid(gid));
  if (!row) return { node: null };
  const metafields = connection(row.metafields);
  const metafield = metafields.nodes.find(f => f.key === vars.key) ?? null;
  return { node: { id: gid, metafields, metafield } };
}

const setInput = z.array(z.object({ ownerId }).passthrough().transform(({ ownerId, ...input }, ctx) => {
  const parsed = fieldSchema.safeParse(input);
  if (parsed.success) return { ownerId, ...parsed.data };
  ctx.addIssue({ code: 'custom', message: parsed.error.issues[0].message });
  return z.NEVER;
})).min(1).max(25);
const deleteInput = z.array(identifier.extend({ ownerId }).strict()).min(1).max(25);

function mutation(remove: boolean) {
  const operation = remove ? 'metafieldsDelete' : 'metafieldsSet';
  const payload = remove ? 'deletedMetafields' : 'metafields';
  const failure = (message: string) => ({
    [operation]: { [payload]: null, userErrors: [{ field: ['metafields'], message }] },
  });
  return async (vars: GraphqlVariables) => {
    const parsed = remove ? deleteInput.safeParse(vars.metafields) : setInput.safeParse(vars.metafields);
    if (!parsed.success) return failure(parsed.error.issues[0].message);
    const groups = new Map<string, { set: Field[]; remove: Identifier[] }>();
    for (const { ownerId, ...field } of parsed.data) {
      const group = groups.get(ownerId) ?? { set: [], remove: [] };
      if (hasValue(field)) group.set.push(field);
      else group.remove.push(field);
      groups.set(ownerId, group);
    }
    try {
      await prisma.$transaction(async tx => {
        for (const [gid, group] of groups) {
          if (!uniqueKeys([...group.set, ...group.remove])) throw new FieldError('Duplicate key');
          await editFields(tx, z.enum(owners).parse(gidType(gid)), decodeGid(gid), group.set, group.remove);
        }
      }, { timeout: 30000 });
      return { [operation]: { [payload]: parsed.data, userErrors: [] } };
    } catch (err) {
      if (err instanceof FieldError) return failure(err.message);
      throw err;
    }
  };
}

export const resolveMetafieldsSet = mutation(false);
export const resolveMetafieldsDelete = mutation(true);
