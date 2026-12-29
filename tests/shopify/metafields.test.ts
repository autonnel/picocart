import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fieldsSchema } from '@/lib/metafields/validation';
import { runWithTenant } from '@/lib/tenant/context';
import { executeGraphql } from '@/lib/shopify/graphql/handler';
import { installTestPrisma } from '../setup/global';
import { getProductRepository } from '@/lib/repositories/product.repository';
import * as settings from '@/pages/api/settings/custom-data';
import { changeDefinition } from '@/lib/metafields/definitions';
import { definitions } from '@/lib/metafields/store';
import { GET, PUT, DELETE } from '@/pages/api/metafields';
import { createSession } from '@/lib/auth/session';
import { seedSystemRolesForTenant } from '@/lib/permissions';
import { makeContext } from './helpers';

const text = { key: 'material', type: 'single_line_text_field', value: 'Cotton' };
const decimal = { key: 'cost', type: 'number_decimal', value: 1.25 };

it('accepts only single-line text and finite decimal fields', () => {
  expect(fieldsSchema.parse([text, decimal])[1].value).toBe('1.25');
  expect(fieldsSchema.parse([{ ...decimal, value: '-2.500' }])[0].value).toBe('-2.500');
  for (const value of ['', ' ', '0xff', '1.2.3', '1e800', NaN, Infinity, null, false]) {
    expect(fieldsSchema.safeParse([{ ...decimal, value }]).success).toBe(false);
  }
  for (const input of [[text, text], [{ ...text, value: 'x\ny' }], [{ ...text, type: 'boolean' }],
    [{ ...text, key: 'bad.name' }], [{ ...text, value: 1 }]]) {
    expect(fieldsSchema.safeParse(input).success).toBe(false);
  }
});

const tenantId = 'test-fields-' + crypto.randomUUID();
const scoped = <T>(fn: () => T) => runWithTenant({ id: tenantId }, fn);
const db = await installTestPrisma();
const operation = async (name: string, variables: Record<string, unknown>, writeAccess = true) => {
  const result = await scoped(() => executeGraphql({
    query: (name === 'Metafields' ? 'query ' : 'mutation ') + name + ' { node { id } }', variables,
  }, { writeAccess }));
  return { status: result.status, data: result.body.data as any, errors: result.body.errors };
};

describe.skipIf(!db)('metafields', () => {
  let productId: string;
  let ownerId: string;
  let variantId: string;
  beforeAll(async () => {
    await db!.tenant.create({ data: { id: tenantId } });
    for (const owner of ['Product', 'ProductVariant', 'Customer', 'Order', 'LineItem'] as const) {
      for (const { key, type } of [text, decimal]) {
        await scoped(() => changeDefinition(owner, {
          action: 'create', field: { displayName: key, key, type: type as 'number_decimal' | 'single_line_text_field' },
        }));
      }
    }
    const product = await scoped(() => getProductRepository().create({
      handle: 'sample', title: 'Sample', metafields: [text], variants: [{ title: 'One', metafields: [decimal] }],
    }));
    productId = product.id;
    ownerId = 'gid://shopify/Product/' + productId;
    variantId = 'gid://shopify/ProductVariant/' + product.variants[0].id;
  });

  afterAll(async () => {
    await db!.order.deleteMany({ where: { tenantId } });
    await db!.product.deleteMany({ where: { tenantId } });
    await db!.customer.deleteMany({ where: { tenantId } });
    await db!.metafieldDefinition.deleteMany({ where: { tenantId } });
    await db!.user.deleteMany({ where: { tenantId } });
    await db!.role.deleteMany({ where: { tenantId } });
    await db!.tenant.delete({ where: { id: tenantId } });
  });

  it('uses the key alone and returns displayName on definitions only', async () => {
    const settings = await scoped(() => definitions('Product'));
    expect(settings.find(d => d.key === 'material')).toEqual({
      key: 'material', type: 'single_line_text_field', displayName: 'material',
    });
    const read = await operation('Metafields', { ownerId, key: 'material' });
    expect(read.data.node.metafield).toEqual(text);
    expect(fieldsSchema.safeParse([{ ...text, namespace: 'legacy' }]).success).toBe(false);
    expect(fieldsSchema.safeParse([text, { ...decimal, key: text.key }]).success).toBe(false);
  });

  it('only accepts globally defined fields and never creates a definition on a value write', async () => {
    const unknown = { ...text, key: 'unknown' };
    const result = await operation('MetafieldsSet', { metafields: [{ ownerId, ...unknown }] });
    expect(result.data.metafieldsSet.userErrors[0].message).toContain('Undefined metafield');
    await expect(scoped(() => getProductRepository().create({
      title: 'Bad', handle: 'bad', metafields: [unknown],
    }))).rejects.toThrow('Undefined metafield');
    expect(await scoped(() => definitions('Product'))).toHaveLength(2);
    expect(await runWithTenant({ id: 'another' }, () => definitions('Product'))).toHaveLength(0);
    expect(await db!.product.count({ where: { tenantId, handle: 'bad' } })).toBe(0);
  });

  it('protects populated definitions and keeps names independent of values', async () => {
    const field = { key: text.key };
    await expect(scoped(() => changeDefinition('Product', { action: 'delete', field }))).rejects.toThrow('saved values');
    await scoped(() => changeDefinition('Product', { action: 'rename', field: { ...field, displayName: 'Fabric' } }));
    expect((await scoped(() => definitions('Product'))).find(d => d.key === field.key)?.displayName).toBe('Fabric');
    expect((await operation('Metafields', { ownerId })).data.node.metafields.nodes).toEqual([text]);
  });

  it('upserts a single key, retains siblings, enforces write access and deletes', async () => {
    const input = { metafields: [{ ownerId, ...decimal }] };
    expect((await operation('MetafieldsSet', input, false)).status).toBe(403);
    const result = await operation('MetafieldsSet', input);
    expect(result.data.metafieldsSet.userErrors).toEqual([]);
    const read = await operation('Metafields', { ownerId, key: 'cost' });
    expect(read.data.node.metafields.nodes).toHaveLength(2);
    expect(read.data.node.metafield.value).toBe('1.25');
    const del = await operation('MetafieldsDelete', { metafields: [{ ownerId, key: decimal.key }] });
    expect(del.data.metafieldsDelete.userErrors).toEqual([]);
    expect((await operation('Metafields', { ownerId })).data.node.metafields.nodes).toEqual([text]);
  });

  it('rejects conflicting types on another product and rolls back the whole batch', async () => {
    const second = await db!.product.create({ data: { tenantId, title: 'Two', handle: 'two', tags: [] } });
    const result = await operation('MetafieldsSet', { metafields: [
      { ownerId: variantId, ...text }, { ownerId: 'gid://shopify/Product/' + second.id, ...decimal, key: text.key },
    ] });
    expect(result.data.metafieldsSet.userErrors[0].message).toContain('requires type');
    expect((await operation('Metafields', { ownerId: variantId })).data.node.metafields.nodes).toHaveLength(1);
    const other = await runWithTenant({ id: 'other' }, () => executeGraphql({
      query: 'query Metafields { node { id } }', variables: { ownerId },
    }, { writeAccess: true }));
    expect(other.body.data).toEqual({ node: null });
  });

  it('keeps order and line fields with the order and supports customer fields', async () => {
    const order = { email: 'buyer@example.test', metafields: [text], lineItems: [{ quantity: 1, metafields: [decimal] }] };
    const result = await operation('OrderCreate', { order });
    expect(result.data.orderCreate.userErrors).toEqual([]);
    const saved = result.data.orderCreate.order;
    expect(saved.metafields.nodes).toEqual([text]);
    const line = saved.lineItems.edges[0].node;
    expect(line.metafields.nodes[0].value).toBe('1.25');
    const customer = await db!.customer.findFirstOrThrow({ where: { tenantId } });
    const ids = [saved.id, line.id, 'gid://shopify/Customer/' + customer.id];
    const changed = await operation('MetafieldsSet', { metafields: ids.map(ownerId => ({ ownerId, ...text, value: 'Linen' })) });
    expect(changed.data.metafieldsSet.userErrors).toEqual([]);
    for (const id of ids) {
      expect((await operation('Metafields', { id, key: text.key })).data.node.metafield.value).toBe('Linen');
    }
    const invalid = await operation('OrderCreate', { order: { ...order, lineItems: [{ metafields: [{ ...decimal, value: 'x' }] }] } });
    expect(invalid.data.orderCreate.userErrors).toHaveLength(1);
    expect(await db!.order.count({ where: { tenantId } })).toBe(1);
  });

  it('separates admin edits from viewer access', async () => {
    await seedSystemRolesForTenant(tenantId);
    for (const name of ['viewer', 'admin']) {
      const role = await db!.role.findFirstOrThrow({ where: { tenantId, name } });
      const user = await db!.user.create({ data: { tenantId, username: name } });
      await db!.userRole.create({ data: { tenantId, roleId: role.id, userId: user.id } });
      const session = await createSession(user.id, tenantId);
      const call = (method: 'GET' | 'PUT' | 'DELETE', body?: unknown) => scoped(async () => {
        const context = makeContext({ url: 'https://test.local/api/metafields?ownerType=Product&id=' + productId, method, body });
        context.cookies = { get: () => ({ value: session.token }) } as unknown as typeof context.cookies;
        return await ({ GET, PUT, DELETE })[method](context);
      });
      const configure = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', body?: unknown) => scoped(async () => {
        const context = makeContext({ url: 'https://test.local/api/settings/custom-data?ownerType=Product', method, body });
        context.cookies = { get: () => ({ value: session.token }) } as unknown as typeof context.cookies;
        return settings[method](context);
      });
      const id = { key: 'style' };
      const field = { ...id, type: 'single_line_text_field', displayName: 'Style' };
      expect((await configure('POST', field)).status).toBe(name === 'admin' ? 201 : 403);
      if (name === 'admin') {
        expect((await configure('POST', { ...field, displayName: 'Alternate' })).status).toBe(409);
        expect((await configure('POST', { ...field, namespace: 'legacy' })).status).toBe(400);
        expect((await configure('PUT', { ...field, type: 'number_decimal' })).status).toBe(400);
        expect((await configure('PUT', { ...id, displayName: 'Design' })).status).toBe(200);
        const values = await (await call('GET')).json() as any;
        expect(values.definitions).toContainEqual({ ...field, displayName: 'Design' });
        expect(values.metafields.some((f: any) => f.key === id.key)).toBe(false);
        expect((await configure('DELETE', id)).status).toBe(200);
        expect((await call('PUT', { ...text, key: id.key })).status).toBe(409);
      }
      const loaded = await call('GET');
      expect(await loaded.json()).toMatchObject({ canWrite: name === 'admin' });
      const expected = name === 'admin' ? 200 : 403;
      expect((await call('PUT', decimal)).status).toBe(expected);
      expect((await call('DELETE', { key: decimal.key })).status).toBe(expected);
    }
  });
});
