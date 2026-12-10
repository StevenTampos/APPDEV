import { useCallback, useEffect, useState } from 'react';
import { Pencil, RotateCw, UserPlus } from 'lucide-react';
import { ApiError, api } from '../../api/client.js';
import { useAuth } from '../../auth/AuthContext.jsx';

const blankMember = { name: '', schedule: '' };

function validateMember(values) {
  const errors = {};
  if (!values.name.trim()) errors.name = 'Enter the member’s name';
  if (!values.schedule.trim()) errors.schedule = 'Enter when the member is at the hall';
  return errors;
}

function MemberFields({ prefix, values, errors, onChange }) {
  const field = (name, label, hint) => {
    const id = `${prefix}-${name}`;
    return <div className={`field ${errors[name] ? 'field-invalid' : ''}`}><label htmlFor={id}>{label}<span className="required-marker"> required</span></label><span className="field-hint" id={`${id}-hint`}>{hint}</span><input id={id} maxLength={160} value={values[name]} onChange={(event) => onChange(name, event.target.value)} aria-invalid={Boolean(errors[name])} aria-describedby={errors[name] ? `${id}-error` : `${id}-hint`} />{errors[name] && <span className="field-error" id={`${id}-error`} role="alert">{errors[name]}</span>}</div>;
  };
  return <>{field('name', 'Name', 'For example, Kgd. Maria Santos')}{field('schedule', 'Schedule at the barangay hall', 'For example, Mon/Wed, 8 AM–12 NN')}</>;
}

export function LuponMembersPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [values, setValues] = useState(blankMember);
  const [errors, setErrors] = useState({});
  const [editing, setEditing] = useState(null);
  const [editErrors, setEditErrors] = useState({});
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try { setMembers(await api.get('/lupon-members')); }
    catch (cause) { setLoadError(cause.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  // Runs one save; the server re-sorts the list, so reload instead of patching rows in place.
  const save = async (request, success, showErrors) => {
    if (busy) return false;
    setBusy(true);
    setNotice('');
    setActionError('');
    try {
      const saved = await request();
      setNotice(success(saved));
      await load();
      return true;
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 422) showErrors(cause.fields);
      setActionError(cause.message);
      return false;
    } finally { setBusy(false); }
  };

  const addMember = async (event) => {
    event.preventDefault();
    const validation = validateMember(values);
    setErrors(validation);
    if (Object.keys(validation).length) { document.getElementById(`new-${Object.keys(validation)[0]}`)?.focus(); return; }
    if (await save(() => api.post('/lupon-members', values), (member) => `Added ${member.name}.`, setErrors)) setValues(blankMember);
  };
  const saveEdit = async (event) => {
    event.preventDefault();
    const validation = validateMember(editing);
    setEditErrors(validation);
    if (Object.keys(validation).length) { document.getElementById(`edit-${Object.keys(validation)[0]}`)?.focus(); return; }
    if (await save(() => api.patch(`/lupon-members/${editing.id}`, { name: editing.name, schedule: editing.schedule }), (member) => `Saved ${member.name}.`, setEditErrors)) setEditing(null);
  };
  const toggleActive = (member) => save(() => api.patch(`/lupon-members/${member.id}`, { is_active: !member.is_active }), (updated) => `${updated.name} is now ${updated.is_active ? 'active' : 'archived'}.`, setEditErrors);

  return <div className="page-wrap">
    <header className="page-heading"><div><p className="greeting">Barangay workspace</p><h1>Lupon Members</h1><p>Who the parties of a Pending Lupon case can meet, and when each member is at the barangay hall.</p></div></header>
    {notice && <div className="notice notice-success" role="status">{notice}</div>}
    {actionError && <div className="notice notice-error" role="alert">{actionError}</div>}
    {isAdmin ? <form className="intake-form" onSubmit={addMember} noValidate>
      <div className="form-section"><div className="form-section-heading"><UserPlus size={18} /><div><h2>Add a Lupon member</h2><p>Desk staff can assign active members to cases.</p></div></div>
        <div className="form-grid"><MemberFields prefix="new" values={values} errors={errors} onChange={(name, value) => { setValues((current) => ({ ...current, [name]: value })); setErrors((current) => ({ ...current, [name]: undefined })); }} /></div>
      </div>
      <div className="form-actions"><button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Add member'}</button></div>
    </form> : <p className="small-note">Only barangay administrators can change this list.</p>}

    <section className="record-section" aria-label="Lupon members">
      <div className="record-section-top"><div><h2>Members</h2><p>{loading ? 'Loading members…' : loadError ? 'Members unavailable' : `${members.length} ${members.length === 1 ? 'member' : 'members'}`}</p></div>{loadError && <button className="button button-quiet" onClick={load}><RotateCw size={15} /> Retry</button>}</div>
      {loadError && <div className="notice notice-error" role="alert">{loadError}</div>}
      {loading ? <div className="table-loading" role="status">Loading members…</div> : !loadError && members.length > 0 && <div className="table-scroll"><table className="records-table">
        <thead><tr><th scope="col">Name</th><th scope="col">Schedule</th><th scope="col">Status</th>{isAdmin && <th scope="col"><span className="visually-hidden">Actions</span></th>}</tr></thead>
        <tbody>{members.map((member) => <tr key={member.id}>
          <td>{member.name}</td>
          <td>{member.schedule}</td>
          <td><span className={`status-badge ${member.is_active ? 'status-settled_at_desk' : 'status-draft'}`}><i aria-hidden="true" />{member.is_active ? 'Active' : 'Archived'}</span></td>
          {isAdmin && <td>
            <div className="row-actions">
              <button className="button button-quiet" aria-label={`Edit ${member.name}`} aria-expanded={editing?.id === member.id} onClick={() => { setEditing(editing?.id === member.id ? null : member); setEditErrors({}); }}><Pencil size={14} /> Edit</button>
              <button className="button button-quiet" aria-label={`${member.is_active ? 'Archive' : 'Restore'} ${member.name}`} disabled={busy} onClick={() => toggleActive(member)}>{member.is_active ? 'Archive' : 'Restore'}</button>
            </div>
            {editing?.id === member.id && <form className="row-reset-form" onSubmit={saveEdit} noValidate>
              <MemberFields prefix="edit" values={editing} errors={editErrors} onChange={(name, value) => { setEditing((current) => ({ ...current, [name]: value })); setEditErrors((current) => ({ ...current, [name]: undefined })); }} />
              <div className="row-actions"><button className="button button-primary" type="submit" disabled={busy}>Save member</button><button className="button button-quiet" type="button" onClick={() => setEditing(null)}>Cancel</button></div>
            </form>}
          </td>}
        </tr>)}</tbody>
      </table></div>}
      {!loading && !loadError && !members.length && <p className="muted-copy">No Lupon members yet.{isAdmin ? ' Add the first one above.' : ' Ask your barangay administrator to add them.'}</p>}
    </section>
  </div>;
}
