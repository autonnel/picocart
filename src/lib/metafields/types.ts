export const owners = ['Product', 'ProductVariant', 'Order', 'LineItem', 'Customer'] as const;
export type Owner = typeof owners[number];

export const fieldTypes = {
  single_line_text_field: 'Text',
  number_decimal: 'Decimal',
};

export type FieldType = keyof typeof fieldTypes;
export type Field = { key: string; type: FieldType; value: string };
export function hasValue(item: Identifier): item is Field {
  return 'value' in item && 'type' in item;
}
export type Definition = Omit<Field, 'value'> & { displayName: string };
export const ownerLabels: Record<Owner, string> = {
  Product: 'Products',
  ProductVariant: 'Product variants',
  Order: 'Orders',
  LineItem: 'Order line items',
  Customer: 'Customers',
};
export type Identifier = Pick<Field, 'key'>;
export const storedFields = (raw: unknown): Field[] => Array.isArray(raw) ? raw : [];

export function fieldChanges(before: Field[], after: Field[]) {
  const previous = new Map(before.map(f => [f.key, f.value]));
  const present = new Set(after.map(f => f.key));
  const set = after.filter(f => previous.get(f.key) !== f.value);
  const remove = before.filter(f => !present.has(f.key)).map(({ key }) => ({ key }));
  return set.length || remove.length ? { set, remove } : undefined;
}
