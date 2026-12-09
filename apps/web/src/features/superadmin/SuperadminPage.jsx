import { useCallback, useEffect, useMemo, useState } from 'react';
import { KeyRound, Pencil, RotateCw, Search, UserPlus } from 'lucide-react';
import { ApiError, api } from '../../api/client.js';
import { useAuth } from '../../auth/AuthContext.jsx';

const USERNAME_PATTERN = /^[a-z0-9_.]{3,80}$/;
const blankAdmin = { barangay_id: '', username: '', display_name: '', password: '' };

function Field({ id, label, required, hint, error, children }) {
  return <div className={`field ${error ? 'field-invalid' : ''}`}><label htmlFor={id}>{label}{required && <span className="required-marker"> required</span>}</label>{hint && <span className="field-hint" id={`${id}-hint`}>{hint}</span>}{children}{error && <span className="field-error" id={`${id}-error`} role="alert">{error}</span>}</div>;
}

function validateNewAdmin(values) {
  const errors = {};
  if (!values.barangay_id) errors.barangay_id = 'Choose a barangay';
  const username = values.username.trim().toLowerCase();
  if (!username) errors.username = 'Enter a username';
  else if (!USERNAME_PATTERN.test(username)) errors.username = 'Use 3–80 letters, numbers, dots, or underscores';
  if (!values.display_name.trim()) errors.display_name = 'Enter a display name';
  if (values.password.length < 10 || values.password.length > 128) errors.password = 'Use 10–128 characters';
  return errors;
}

// Superadmins create, rename, archive/restore and reset passwords of barangay administrators. Nothing is deleted.
export function SuperadminPage() {
  const { user } = useAuth();
  const isSuperadmin = user?.role === 'superadmin';
  const [admins, setAdmins] = useState([]);
  const [barangays, setBarangays] = useState([]);
  const [loading, setLoading] = useState(isSuperadmin);
  const [loadError, setLoadError] = useState('');
  const [values, setValues] = useState(blankAdmin);
  const [errors, setErrors] = useState({});
  const [createError, setCreateError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [query, setQuery] = useState('');
  const [panel, setPanel] = useState(null);
  const [panelValue, setPanelValue] = useState('');
  const [panelError, setPanelError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [adminRows, barangayRows] = await Promise.all([api.get('/superadmin/admins'), api.get('/superadmin/barangays')]);
      setAdmins(adminRows);
      setBarangays(barangayRows);
    } catch (cause) { setLoadError(cause.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { if (isSuperadmin) load(); }, [isSuperadmin, load]);

  const cities = useMemo(() => [...new Set(barangays.map((row) => row.city_name))], [barangays]);
  const visibleAdmins = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return admins;
    return admins.filter((admin) => [admin.username, admin.display_name, admin.barangay.name, admin.barangay.city_name].some((text) => text.toLowerCase().includes(needle)));
  }, [admins, query]);

  if (!isSuperadmin) {
    return <div className="page-wrap">
      <header className="page-heading"><div><p className="greeting">System</p><h1>Administrators</h1></div></header>
      <div className="notice notice-neutral" role="status">Managing barangay administrators is available to superadministrators.</div>
    </div>;
  }

  const update = (name) => (event) => {
    setValues((current) => ({ ...current, [name]: event.target.value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
    setCreateError('');
  };

  const createAdmin = async (event) => {
    event.preventDefault();
    if (busy) return;
    const validation = validateNewAdmin(values);
    setErrors(validation);
    setCreateError('');
    setNotice('');
    if (Object.keys(validation).length) {
      document.getElementById(Object.keys(validation)[0])?.focus();
      return;
    }
    setBusy(true);
    try {
      const created = await api.post('/superadmin/admins', { ...values, barangay_id: Number(values.barangay_id) });
      setValues(blankAdmin);
      setNotice(`Created ${created.username} for ${created.barangay.name}, ${created.barangay.city_name}.`);
      await load();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 422) setErrors((current) => ({ ...current, ...cause.fields }));
      setCreateError(cause.message);
    } finally { setBusy(false); }
  };

  const changeAdmin = async (admin, changes, success) => {
    setNotice('');
    setActionError('');
    try {
      const updated = await api.patch(`/superadmin/admins/${admin.id}`, changes);
      setAdmins((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setNotice(success(updated));
      return true;
    } catch (cause) {
      setActionError(cause.message);
      return false;
    }
  };

  const openPanel = (admin, kind) => {
    const same = panel?.id === admin.id && panel.kind === kind;
    setPanel(same ? null : { id: admin.id, kind });
    setPanelValue(kind === 'rename' ? admin.display_name : '');
    setPanelError('');
  };

  const submitPanel = async (event, admin) => {
    event.preventDefault();
    setPanelError('');
    const inputId = `${panel.kind}-${admin.id}`;
    if (panel.kind === 'rename') {
      if (!panelValue.trim()) { setPanelError('Enter a display name'); document.getElementById(inputId)?.focus(); return; }
      if (await changeAdmin(admin, { display_name: panelValue }, (updated) => `Renamed ${updated.username} to ${updated.display_name}.`)) setPanel(null);
      return;
    }
    if (panelValue.length < 10 || panelValue.length > 128) { setPanelError('Use 10–128 characters'); document.getElementById(inputId)?.focus(); return; }
    try {
      await api.post(`/superadmin/admins/${admin.id}/password`, { password: panelValue });
      setPanel(null);
      setNotice(`Password reset for ${admin.username}. Their existing sign-ins were ended.`);
    } catch (cause) { setPanelError(cause.message); }
  };

  return <div className="page-wrap">
    <header className="page-heading"><div><p className="greeting">System</p><h1>Administrators</h1><p>Give each barangay its administrator. Administrators then add their own desk staff.</p></div></header>
    {notice && <div className="notice notice-success" role="status">{notice}</div>}
    {actionError && <div className="notice notice-error" role="alert">{actionError}</div>}
    <form className="intake-form" onSubmit={createAdmin} noValidate>
      <div className="form-section"><div className="form-section-heading"><UserPlus size={18} /><div><h2>Add an administrator</h2><p>Share the temporary password privately. They should change it after signing in.</p></div></div>
        <div className="form-grid">
          <Field id="barangay_id" label="Barangay" required error={errors.barangay_id}><select id="barangay_id" value={values.barangay_id} onChange={update('barangay_id')} aria-invalid={Boolean(errors.barangay_id)}><option value="">Select a barangay</option>{cities.map((city) => <optgroup key={city} label={city}>{barangays.filter((row) => row.city_name === city).map((row) => <option key={row.id} value={row.id}>{row.name}{row.active_admins ? ` (${row.active_admins} admin${row.active_admins === 1 ? '' : 's'})` : ''}</option>)}</optgroup>)}</select></Field>
          <Field id="username" label="Username" required hint="3–80 letters, numbers, dots, or underscores" error={errors.username}><input id="username" autoComplete="off" maxLength={80} value={values.username} onChange={update('username')} aria-invalid={Boolean(errors.username)} aria-describedby={errors.username ? 'username-error' : 'username-hint'} /></Field>
          <Field id="display_name" label="Display name" required error={errors.display_name}><input id="display_name" maxLength={160} value={values.display_name} onChange={update('display_name')} aria-invalid={Boolean(errors.display_name)} /></Field>
          <Field id="password" label="Temporary password" required hint="10–128 characters" error={errors.password}><input id="password" type="password" autoComplete="new-password" maxLength={128} value={values.password} onChange={update('password')} aria-invalid={Boolean(errors.password)} aria-describedby={errors.password ? 'password-error' : 'password-hint'} /></Field>
        </div>
      </div>
      {createError && <div className="notice notice-error" role="alert">{createError}</div>}
      <div className="form-actions"><button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create administrator'}</button></div>
    </form>

    <section className="record-section" aria-label="Barangay administrators">
      <div className="record-section-top"><div><h2>Administrators</h2><p>{loading ? 'Loading administrators…' : loadError ? 'Administrators unavailable' : `${visibleAdmins.length} of ${admins.length} administrators`}</p></div>{loadError && <button className="button button-quiet" onClick={load}><RotateCw size={15} /> Retry</button>}</div>
      <div className="search-field"><Search size={17} /><input aria-label="Search administrators" placeholder="Username, name, barangay, or city" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
      {loadError && <div className="notice notice-error" role="alert">{loadError}</div>}
      {loading ? <div className="table-loading" role="status">Loading administrators…</div> : !loadError && <div className="table-scroll"><table className="records-table">
        <thead><tr><th scope="col">Username</th><th scope="col">Name</th><th scope="col">Barangay</th><th scope="col">Status</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
        <tbody>{visibleAdmins.map((admin) => <tr key={admin.id}>
          <td>{admin.username}</td>
          <td>{admin.display_name}</td>
          <td>{admin.barangay.name}<span className="case-source">{admin.barangay.city_name}</span></td>
          <td><span className={`status-badge ${admin.is_active ? 'status-settled_at_desk' : 'status-draft'}`}><i aria-hidden="true" />{admin.is_active ? 'Active' : 'Archived'}</span></td>
          <td>
            <div className="row-actions">
              <button className="button button-quiet" aria-expanded={panel?.id === admin.id && panel.kind === 'rename'} onClick={() => openPanel(admin, 'rename')}><Pencil size={14} /> Rename</button>
              <button className="button button-quiet" onClick={() => changeAdmin(admin, { is_active: !admin.is_active }, (updated) => `${updated.username} is now ${updated.is_active ? 'active' : 'archived'}.`)}>{admin.is_active ? 'Archive' : 'Restore'}</button>
              <button className="button button-quiet" aria-expanded={panel?.id === admin.id && panel.kind === 'password'} onClick={() => openPanel(admin, 'password')}><KeyRound size={14} /> Reset password</button>
            </div>
            {panel?.id === admin.id && <form className="row-reset-form" onSubmit={(event) => submitPanel(event, admin)} noValidate>
              <Field id={`${panel.kind}-${admin.id}`} label={panel.kind === 'rename' ? `Display name for ${admin.username}` : `New password for ${admin.username}`} hint={panel.kind === 'password' ? '10–128 characters' : undefined} error={panelError}>
                <input id={`${panel.kind}-${admin.id}`} type={panel.kind === 'password' ? 'password' : 'text'} autoComplete={panel.kind === 'password' ? 'new-password' : 'off'} maxLength={panel.kind === 'password' ? 128 : 160} value={panelValue} onChange={(event) => { setPanelValue(event.target.value); setPanelError(''); }} aria-invalid={Boolean(panelError)} />
              </Field>
              <div className="row-actions"><button className="button button-primary" type="submit">{panel.kind === 'rename' ? 'Save name' : 'Set new password'}</button><button className="button button-quiet" type="button" onClick={() => setPanel(null)}>Cancel</button></div>
            </form>}
          </td>
        </tr>)}</tbody>
      </table></div>}
    </section>
  </div>;
}
