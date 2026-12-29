import { type Field, type Definition } from '@/lib/metafields/types';

interface Props {
  definitions: Definition[];
  fields: Field[];
  disabled?: boolean;
  onChange: (fields: Field[]) => void;
}

export default function MetafieldInputs({ definitions, fields, disabled, onChange }: Props) {
  const byKey = new Map(fields.map(f => [f.key, f]));
  function update({ key, type }: Definition, value: string) {
    const next = new Map(byKey);
    if (value === '') next.delete(key);
    else next.set(key, { key, type, value });
    onChange([...next.values()]);
  }
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {definitions.map(def => {
        const id = def.key;
        const numeric = def.type === 'number_decimal';
        return (
          <label key={id} className="block text-[13px] text-ds-ink font-medium break-words">
            {def.displayName}
            <input className="block mt-1 w-full min-w-0 rounded-[7px] border border-ds-line bg-ds-card px-3 h-9 text-[13px] text-ds-ink font-normal disabled:bg-ds-surface2"
              type={numeric ? 'number' : 'text'} step={numeric ? 'any' : undefined}
              disabled={disabled} maxLength={numeric ? 128 : 65536}
              value={byKey.get(id)?.value ?? ''} onChange={e => update(def, e.target.value)} />
          </label>
        );
      })}
    </div>
  );
}
