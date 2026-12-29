import { useState } from 'react';
import { fieldTypes, owners, ownerLabels, type Definition, type Owner } from '@/lib/metafields/types';
import Button from '../ui/ds/Button';

const blank: Definition = { displayName: '', key: '', type: 'single_line_text_field' };
const input = 'mt-1 block h-9 w-full rounded-[7px] border border-ds-line bg-ds-card px-3 text-[13px] text-ds-ink disabled:bg-ds-surface2 disabled:text-ds-muted';
const endpoint = (owner: Owner) => '/api/settings/custom-data?ownerType=' + owner;

export default function CustomDataPanel({ initial }: { initial: Definition[] }) {
  const [owner, setOwner] = useState<Owner>('Product');
  const [rows, setRows] = useState(initial);
  const [draft, setDraft] = useState<Definition | null>(null);
  const [editing, setEditing] = useState(false);
  const [keyEdited, setKeyEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function open(field?: Definition) {
    setError('');
    setEditing(!!field);
    setKeyEdited(!!field);
    setDraft(field ?? blank);
  }

  async function request(target: Owner, method = 'GET', body?: object) {
    setBusy(true);
    setError('');
    try {
      const response = await fetch(endpoint(target), {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await response.json() as { definitions: Definition[]; error?: string };
      if (!response.ok) throw new Error(data.error || 'Could not update definitions');
      setOwner(target);
      setRows(data.definitions);
      setDraft(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function save(field: Definition) {
    const { displayName, key } = field;
    void request(owner, editing ? 'PUT' : 'POST', editing ? { displayName, key } : field);
  }

  return (
    <section className="rounded-[10px] border border-ds-line bg-ds-card p-6 text-[13px] text-ds-ink space-y-5">
      <div className="flex flex-wrap items-center gap-3 border-b border-ds-line">
        {owners.map(kind => (
          <button type="button" key={kind} disabled={busy || !!draft} aria-pressed={owner === kind}
            className={'px-2 pb-3 border-b-2 font-medium ' + (owner === kind ? 'border-ds-ink' : 'border-transparent text-ds-muted')}
            onClick={() => request(kind)}>{ownerLabels[kind]}</button>
        ))}
      </div>
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="font-semibold text-[15px]">Metafield definitions</h2>
          <p className="mt-1 text-ds-muted">Each definition adds a field to all {ownerLabels[owner].toLowerCase()}. Values are saved separately on each record.</p>
        </div>
        {!draft && <Button variant="primary" disabled={busy} onClick={() => open()}>Add definition</Button>}
      </div>
      {draft && (
        <form className="p-4 border border-ds-line rounded-[8px] space-y-4" onSubmit={e => { e.preventDefault(); save(draft); }}>
          <h3 className="font-semibold">{editing ? 'Edit definition' : 'New definition'}</h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label>Display name
              <input autoFocus className={input} required maxLength={120} value={draft.displayName} placeholder="e.g. Material" onChange={e => {
                const displayName = e.target.value;
                const key = displayName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64);
                setDraft({ ...draft, displayName, key: keyEdited ? draft.key : key });
              }} />
            </label>
            <label>Key
              <input className={input} required disabled={editing} minLength={2} maxLength={64} value={draft.key} placeholder="e.g. material"
                onChange={e => { setKeyEdited(true); setDraft({ ...draft, key: e.target.value }); }} />
            </label>
            <label>Type
              <select className={input} disabled={editing} value={draft.type}
                onChange={e => setDraft({ ...draft, type: e.target.value as Definition['type'] })}>
                {Object.entries(fieldTypes).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
              </select>
            </label>
          </div>
          <p className="text-ds-muted text-[12px]">The key and type cannot be changed after saving. Use letters, digits, underscores or hyphens for the key.</p>
          <div className="flex gap-2">
            <Button disabled={busy || !draft.displayName.trim()} type="submit" variant="primary">Save definition</Button>
            <Button disabled={busy} type="button" onClick={() => { setDraft(null); setError(''); }}>Cancel</Button>
          </div>
        </form>
      )}
      {error && <p className="text-ds-bad" role="alert">{error}</p>}
      {!rows.length && !draft && <p className="py-6 text-center text-ds-muted">No definitions yet.</p>}
      {rows.length > 0 && <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="text-ds-muted text-[12px] bg-ds-surface2">
            <tr>{['Display name', 'Key', 'Type', ''].map(label =>
              <th key={label} className="font-medium px-3 py-2">{label}</th>)}</tr>
          </thead>
          <tbody>{rows.map(field => (
            <tr key={field.key} className="border-t border-ds-line">
              <td className="px-3 py-3 font-medium break-words">{field.displayName}</td>
              <td className="px-3 py-3 font-ds-mono text-ds-muted break-all">{field.key}</td>
              <td className="px-3 py-3">{fieldTypes[field.type]}</td>
              <td className="px-3 py-3"><div className="flex gap-2 justify-end">
                <Button size="sm" disabled={busy || !!draft} onClick={() => open(field)}>Edit</Button>
                <Button size="sm" variant="ghost" disabled={busy || !!draft} onClick={() => {
                  if (confirm('Delete the definition for ' + field.displayName + '?')) {
                    void request(owner, 'DELETE', { key: field.key });
                  }
                }}>Delete</Button>
              </div></td>
            </tr>
          ))}</tbody>
        </table>
      </div>}
    </section>
  );
}
