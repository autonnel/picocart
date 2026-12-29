import { storedFields } from '@/lib/metafields/types';

export function connection(raw: unknown) {
  const nodes = storedFields(raw);
  return { nodes, edges: nodes.map(node => ({ node })) };
}
