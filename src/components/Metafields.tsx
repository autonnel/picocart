import { useEffect, useState } from 'react';
import Button from './ui/ds/Button';
import MetafieldInputs from './MetafieldInputs';
import { fieldChanges, type Field, type Definition, type Owner } from '@/lib/metafields/types';

type Target = { ownerType: Owner; id: string; label: string };
type Data = { metafields: Field[]; definitions: Definition[]; canWrite: boolean };

export default function Metafields({ targets }: { targets: Target[] }) {
  const [selected, select] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const target = targets.find(t => t.id === selected) ?? targets[0];
  if (!target) return null;
  return (
    <section className="bg-ds-card border border-ds-line rounded-[10px] p-6 text-[13px] text-ds-ink space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[14px] font-semibold">Metafields</h2>
        {targets.length > 1 && (
          <select aria-label="Edit metafields for" disabled={busy} value={target.id}
            className="h-9 max-w-full sm:max-w-xs border border-ds-line rounded-[7px] px-3 bg-ds-card"
            onChange={e => {
              if (dirty && !confirm('Discard unsaved metafield changes?')) return;
              setDirty(false);
              select(e.target.value);
            }}>
            {targets.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        )}
      </div>
      <Editor key={target.id} {...target} setBusy={setBusy} busy={busy} setDirty={setDirty} />
    </section>
  );
}

type EditorProps = Target & { busy: boolean; setBusy: (v: boolean) => void; setDirty: (v: boolean) => void };

function Editor({ ownerType, id, busy, setBusy, setDirty }: EditorProps) {
  const url = '/api/metafields?' + new URLSearchParams({ ownerType, id });
  const [data, setData] = useState<Data>();
  const [draft, setDraft] = useState<Field[]>([]);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    fetch(url, { signal: controller.signal }).then(async response => {
      const body = await response.json() as Data & { error?: string };
      if (!response.ok) throw new Error(body.error);
      setData(body);
      setDraft(body.metafields);
    }).catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [url, retry]);

  if (!data) return error ? (
    <div role="alert">{error} <Button size="sm" onClick={() => setRetry(retry + 1)}>Retry</Button></div>
  ) : <p className="text-ds-muted">Loading metafields...</p>;
  if (!data.definitions.length) return <p className="text-ds-muted">No fields defined for this record.</p>;

  const changes = fieldChanges(data.metafields, draft);
  return (
    <form className="space-y-4" onSubmit={async e => {
      e.preventDefault();
      if (!changes || busy || !data.canWrite) return;
      setBusy(true);
      setError('');
      try {
        const response = await fetch(url, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(changes),
        });
        const body = await response.json() as { metafields: Field[]; error?: string };
        if (!response.ok) throw new Error(body.error || 'Save failed');
        setData({ ...data, metafields: body.metafields });
        setDraft(body.metafields);
        setDirty(false);
        setSaved(true);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setBusy(false);
      }
    }}>
      <MetafieldInputs definitions={data.definitions} fields={draft} disabled={!data.canWrite || busy}
        onChange={next => { setDraft(next); setDirty(!!fieldChanges(data.metafields, next)); setSaved(false); }} />
      {data.canWrite && <Button type="submit" disabled={!changes || busy}>Save metafields</Button>}
      {saved && <span role="status" className="ml-3 text-ds-muted">Saved</span>}
      {error && <p role="alert" className="text-ds-bad">{error}</p>}
    </form>
  );
}
