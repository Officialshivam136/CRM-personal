import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type DeployRequest } from './api';
import { Button, errMsg } from './ui';

// Redeploys that Claude asked for. Nothing runs until the person approves here.
export function Approvals({ items }: { items: DeployRequest[] }) {
  const qc = useQueryClient();
  const done = () => { for (const k of ['dashboard', 'hosting']) qc.invalidateQueries({ queryKey: [k] }); };
  const approve = useMutation({ mutationFn: (id: string) => api(`/hosting/redeploys/${id}/approve`, 'POST'), onSuccess: done, onError: e => { alert(errMsg(e)); done(); } });
  const reject = useMutation({ mutationFn: (id: string) => api(`/hosting/redeploys/${id}/reject`, 'POST'), onSuccess: done });
  if (!items.length) return null;
  return (
    <section aria-label="Waiting for your approval" className="mb-8 rounded-lg border border-saffron bg-saffron-soft p-4">
      <h2 className="mb-1 text-[15px] font-semibold">Waiting for your approval</h2>
      <ul className="divide-y divide-saffron/30">
        {items.map(r => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 py-2.5">
            <div className="min-w-0 flex-1">
              <div className="font-medium">Redeploy {r.name}</div>
              <div className="text-[13px] text-slate">Asked by {r.requestedBy.replace(/^key:/, '')}. Rebuilds the live version; no code changes.</div>
            </div>
            <Button onClick={() => reject.mutate(r.id)} disabled={approve.isPending || reject.isPending}>Reject</Button>
            <Button variant="primary" onClick={() => approve.mutate(r.id)} disabled={approve.isPending || reject.isPending}>{approve.isPending && approve.variables === r.id ? 'Starting…' : 'Approve and redeploy'}</Button>
          </li>))}
      </ul>
    </section>
  );
}
