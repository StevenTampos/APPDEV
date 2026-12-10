import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client.js';

// Shows who the parties should meet; staff can change it only while the case is Pending Lupon.
export function LuponAssignment({ record, onAssigned, onConflict }) {
  const pending = record.status === 'pending_lupon';
  const assigned = record.lupon_member ?? null;
  const assignedId = assigned ? String(assigned.id) : '';
  const [members, setMembers] = useState(null);
  const [choice, setChoice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!pending) return undefined;
    let alive = true;
    api.get('/lupon-members')
      .then((rows) => { if (alive) setMembers(rows.filter((member) => member.is_active)); })
      .catch((cause) => { if (alive) setError(cause.message); });
    return () => { alive = false; };
  }, [pending]);
  useEffect(() => { setChoice(assignedId); }, [assignedId, record.version]);

  if (!pending && !assigned) return null;

  const assign = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onAssigned(await api.patch(`/blotters/${record.id}/lupon-member`, { lupon_member_id: choice ? Number(choice) : null, expected_version: record.version }));
    } catch (cause) {
      if (cause.status === 409) onConflict();
      else setError(cause.fields?.lupon_member_id || cause.message);
    } finally { setBusy(false); }
  };

  return <section className="status-panel" aria-label="Lupon member"><h2>Lupon member</h2>
    {assigned ? <p className="lupon-meet">Meet <strong>{assigned.name}</strong> at the barangay hall<span>{assigned.schedule}</span>{pending && !assigned.is_active && <em>This member is archived. Choose another one.</em>}</p> : <p className="small-note">No one assigned yet.</p>}
    {error && <p className="field-error status-error" role="alert">{error}</p>}
    {pending && members && (members.length ? <form onSubmit={assign}>
      <label className="compact-field"><span>Member to meet</span><select aria-label="Member to meet" value={choice} onChange={(event) => setChoice(event.target.value)}>
        <option value="">Not assigned</option>
        {assigned && !assigned.is_active && <option value={assigned.id}>{assigned.name} (archived)</option>}
        {members.map((member) => <option key={member.id} value={member.id}>{member.name} · {member.schedule}</option>)}
      </select></label>
      <button className="button button-secondary button-wide" disabled={busy || choice === assignedId}>{busy ? 'Saving…' : 'Save Lupon member'}</button>
    </form> : <p className="small-note">No active Lupon members are listed. <Link className="text-link" to="/lupon-members">Open Lupon Members</Link></p>)}
  </section>;
}
