import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CircleAlert } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError, api } from '../../api/client.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { CATEGORY_OPTIONS, INITIAL_STATUS_OPTIONS, OTHER_SITIO_VALUE, RESIDENCY_OPTIONS, blankIntake, buildIntake, getSitioOptions, intakeFromRecord, validateIntake } from '../../utils/intake.js';

function Field({ id, label, required, hint, error, children }) {
  return <div className={`field ${error ? 'field-invalid' : ''}`}><label htmlFor={id}>{label}{required && <span className="required-marker"> required</span>}</label>{hint && <span className="field-hint" id={`${id}-hint`}>{hint}</span>}{children}{error && <span className="field-error" id={`${id}-error`} role="alert"><CircleAlert size={13} />{error}</span>}</div>;
}
function TextInput({ id, value, onChange, type = 'text', maxLength, required, hint, error, ...props }) {
  const describedBy = [error ? `${id}-error` : null, hint ? `${id}-hint` : null].filter(Boolean).join(' ') || undefined;
  return <input id={id} type={type} value={value} onChange={onChange} maxLength={maxLength} required={required} aria-invalid={Boolean(error)} aria-describedby={describedBy} {...props} />;
}
function SitioSelectField({ id, label, value, onChange, options, required, hint, error, emptyLabel = 'Select a sitio or purok' }) {
  const isCustom = Boolean(value) && !options.includes(value);
  const selectValue = isCustom ? OTHER_SITIO_VALUE : value;
  const handleSelectChange = (event) => {
    const next = event.target.value;
    onChange({ target: { value: next === OTHER_SITIO_VALUE ? ' ' : next } });
  };
  const handleSpecifyChange = (event) => {
    const typed = event.target.value;
    onChange({ target: { value: typed.trim() ? typed : ' ' } });
  };
  return (
    <Field id={id} label={label} required={required} hint={hint} error={error}>
      <select
        id={id}
        value={selectValue}
        onChange={handleSelectChange}
        required={required}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
      >
        <option value="">{emptyLabel}</option>
        {options.map((sitio) => (
          <option key={sitio} value={sitio}>{sitio}</option>
        ))}
        <option value={OTHER_SITIO_VALUE}>Others (Please specify)</option>
      </select>
      {isCustom && (
        <input
          id={`${id}-specify`}
          type="text"
          value={value === ' ' ? '' : value}
          onChange={handleSpecifyChange}
          placeholder="Specify sitio, purok, or outside address…"
          maxLength={120}
          style={{ marginTop: '0.5rem' }}
          aria-label={`Specify ${label.toLowerCase()}`}
          autoFocus
        />
      )}
    </Field>
  );
}
export function BlotterFormPage() {
  const { id: editId } = useParams();
  const [draft, setDraft] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [values, setValues] = useState(blankIntake);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(null);
  const navigate = useNavigate();
  const { user } = useAuth();
  const sitioOptions = getSitioOptions(user?.barangay);

  useEffect(() => {
    if (!editId) return undefined;
    let alive = true;
    api.get(`/blotters/${encodeURIComponent(editId)}`).then((record) => {
      if (!alive) return;
      if (record.status !== 'draft') { setLoadError('Only drafts can be edited. This record has already been submitted.'); return; }
      setDraft(record);
      setValues(intakeFromRecord(record));
    }).catch((cause) => { if (alive) setLoadError(cause.message); });
    return () => { alive = false; };
  }, [editId]);
  const set = (name) => (event) => {
    const value = name === 'respondent_unknown' ? event.target.value === 'no' : event.target.value;
    if (name === 'respondent_unknown' && value) {
      setValues((current) => ({ ...current, respondent_unknown: true, respondent_name: '', respondent_contact: '', respondent_sitio: '', respondent_resident_status: 'unknown' }));
      setErrors((current) => ({ ...Object.fromEntries(Object.entries(current).filter(([field]) => !field.startsWith('respondent_'))), respondent_unknown: undefined }));
    } else {
      setValues((current) => ({ ...current, [name]: value }));
      setErrors((current) => ({ ...current, [name]: undefined }));
    }
    setServerError('');
  };
  const submit = async (event, asDraft = false) => {
    event.preventDefault();
    const next = { ...values, status: asDraft || editId ? 'draft' : values.status };
    const validation = validateIntake(next);
    setErrors(validation);
    setServerError('');
    if (Object.keys(validation).length) {
      document.getElementById(Object.keys(validation)[0])?.focus();
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      if (editId) {
        await api.patch(`/blotters/${encodeURIComponent(editId)}`, { intake: buildIntake(next), expected_version: draft.version });
        navigate(`/blotters/${encodeURIComponent(editId)}`, { replace: true });
        return;
      }
      const created = await api.post('/blotters', buildIntake(next));
      if (!created?.case_id || !created?.id) throw new ApiError({ status: 502, code: 'INVALID_RESPONSE', message: 'The service did not return the saved case details. Refresh the records before retrying.' });
      setSaved(created);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 422) setErrors((current) => ({ ...current, ...cause.fields }));
      setServerError(cause?.status === 409 ? `${cause.message} The record was not saved.` : cause?.message || 'The record could not be saved. Your entries remain in this form.');
      if (cause.fields && Object.keys(cause.fields).length) document.getElementById(Object.keys(cause.fields)[0])?.focus();
    } finally { setBusy(false); }
  };
  if (saved) return <div className="page-wrap narrow-wrap"><Link className="back-link" to="/blotters"><ArrowLeft size={15} /> Blotter Records</Link><section className="success-panel" aria-labelledby="saved-title"><span className="success-icon"><Check size={23} /></span><p className="greeting">Saved to the case register</p><h1 id="saved-title">{saved.case_id}</h1><p>This number was issued by the barangay record service. The record is saved as <strong>{saved.status === 'draft' ? 'Draft' : 'an official blotter'}</strong>.{saved.status === 'pending_lupon' && ' Open the record to choose the Lupon member the parties should meet.'}</p><dl className="saved-meta"><div><dt>Complainant</dt><dd>{saved.complainant_name}</dd></div><div><dt>Incident location</dt><dd>{saved.sitio}</dd></div></dl><div className="success-actions"><button className="button button-primary" onClick={() => navigate(`/blotters/${saved.id}`, { replace: true })}>View record</button><Link className="button button-secondary" to="/blotters/new" onClick={() => { setSaved(null); setValues(blankIntake()); }}>Record another</Link></div></section></div>;
  if (editId && loadError) return <div className="page-wrap"><Link className="back-link" to={`/blotters/${encodeURIComponent(editId)}`}><ArrowLeft size={15} /> Back to record</Link><div className="notice notice-error" role="alert">{loadError}</div></div>;
  if (editId && !draft) return <div className="page-wrap"><div className="table-loading" role="status">Loading draft…</div></div>;
  const respondentKnown = !values.respondent_unknown;
  const backTo = editId ? `/blotters/${encodeURIComponent(editId)}` : '/blotters';
  return <div className="page-wrap form-wrap">
    <Link className="back-link" to={backTo}><ArrowLeft size={15} /> {editId ? 'Back to record' : 'Blotter Records'}</Link>
    <header className="page-heading form-heading"><div><p className="greeting">{editId ? draft.case_id : 'New case entry'}</p><h1>{editId ? 'Edit draft' : 'Record an incident'}</h1><p>{editId ? 'Changes are saved to the draft and listed in its record history.' : 'All required details are needed, including when saving a draft.'}</p></div></header>
    {serverError && <div className="notice notice-error" role="alert">{serverError}<span className="notice-detail">Your entries remain in this form. Review the marked fields or retry.</span></div>}
    <form className="intake-form" onSubmit={(event) => submit(event, false)} noValidate>
      <section className="form-section"><div className="form-section-heading"><span className="section-glyph">A</span><div><h2>Incident</h2><p>When and where it happened</p></div></div>
        <div className="form-grid"><Field id="incident_type" label="Incident category" required error={errors.incident_type}><select id="incident_type" value={values.incident_type} onChange={set('incident_type')} aria-invalid={Boolean(errors.incident_type)} aria-describedby={errors.incident_type ? 'incident_type-error' : undefined}><option value="">Select a category</option>{CATEGORY_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></Field>
          <Field id="incident_datetime" label="Date and time" required hint="Philippine time (Asia/Manila)" error={errors.incident_datetime}><TextInput id="incident_datetime" type="datetime-local" value={values.incident_datetime} onChange={set('incident_datetime')} required error={errors.incident_datetime} /></Field>
          <SitioSelectField id="sitio" label="Incident sitio / purok" value={values.sitio} onChange={set('sitio')} options={sitioOptions} required error={errors.sitio} />
          <Field id="landmark" label="Landmark or street address" hint="Optional" error={errors.landmark}><TextInput id="landmark" value={values.landmark} onChange={set('landmark')} maxLength={255} error={errors.landmark} /></Field></div>
      </section>
      <section className="form-section"><div className="form-section-heading"><span className="section-glyph">B</span><div><h2>Complainant</h2><p>Person bringing the incident forward</p></div></div>
        <div className="form-grid"><Field id="complainant_name" label="Full name" required error={errors.complainant_name}><TextInput id="complainant_name" value={values.complainant_name} onChange={set('complainant_name')} maxLength={160} required error={errors.complainant_name} /></Field>
          <Field id="complainant_contact" label="Contact number" hint="Optional; at least seven digits if provided" error={errors.complainant_contact}><TextInput id="complainant_contact" value={values.complainant_contact} onChange={set('complainant_contact')} maxLength={20} error={errors.complainant_contact} inputMode="tel" /></Field>
          <SitioSelectField id="complainant_sitio" label="Home sitio / purok" hint="Optional; do not copy the incident location" value={values.complainant_sitio} onChange={set('complainant_sitio')} options={sitioOptions} emptyLabel="Not specified" error={errors.complainant_sitio} />
          <Field id="complainant_resident_status" label="Residency status" required error={errors.complainant_resident_status}><select id="complainant_resident_status" value={values.complainant_resident_status} onChange={set('complainant_resident_status')} aria-invalid={Boolean(errors.complainant_resident_status)}>{RESIDENCY_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></Field></div>
      </section>
      <section className="form-section"><div className="form-section-heading"><span className="section-glyph">C</span><div><h2>Respondent</h2><p>Enter only details that are known</p></div></div>
        <Field id="respondent_unknown" label="Do you know who the respondent is?" required error={errors.respondent_unknown}><div className="choice-row"><label className={`choice-option ${respondentKnown ? 'choice-selected' : ''}`}><input type="radio" name="respondent_unknown" value="yes" checked={respondentKnown} onChange={set('respondent_unknown')} /><span>Yes, details are known</span></label><label className={`choice-option ${!respondentKnown ? 'choice-selected' : ''}`}><input type="radio" name="respondent_unknown" value="no" checked={!respondentKnown} onChange={set('respondent_unknown')} /><span>Unknown</span></label></div></Field>
        {respondentKnown ? <div className="form-grid respondent-fields"><Field id="respondent_name" label="Full name" required error={errors.respondent_name}><TextInput id="respondent_name" value={values.respondent_name} onChange={set('respondent_name')} maxLength={160} required error={errors.respondent_name} /></Field><Field id="respondent_contact" label="Contact number" hint="Optional" error={errors.respondent_contact}><TextInput id="respondent_contact" value={values.respondent_contact} onChange={set('respondent_contact')} maxLength={20} error={errors.respondent_contact} inputMode="tel" /></Field><SitioSelectField id="respondent_sitio" label="Home sitio / purok" hint="Optional; do not copy the incident location" value={values.respondent_sitio} onChange={set('respondent_sitio')} options={sitioOptions} emptyLabel="Not specified" error={errors.respondent_sitio} /><Field id="respondent_resident_status" label="Residency status" required error={errors.respondent_resident_status}><select id="respondent_resident_status" value={values.respondent_resident_status} onChange={set('respondent_resident_status')} aria-invalid={Boolean(errors.respondent_resident_status)}>{RESIDENCY_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></Field></div> : <p className="unknown-note">Respondent name, contact, home address, and residency will be recorded as unknown.</p>}
      </section>
      <section className="form-section"><div className="form-section-heading"><span className="section-glyph">D</span><div><h2>What happened</h2><p>Write a factual summary in plain language</p></div></div>
        <Field id="narrative" label="Incident narrative and initial actions" required error={errors.narrative}><textarea id="narrative" rows="6" maxLength={5000} value={values.narrative} onChange={set('narrative')} aria-invalid={Boolean(errors.narrative)} aria-describedby={errors.narrative ? 'narrative-error' : 'narrative-count'} required /><span id="narrative-count" className="field-hint count-hint">{values.narrative.length.toLocaleString()} / 5,000 characters</span></Field>
        {!editId && <div className="form-grid status-row"><Field id="status" label="Initial status" required error={errors.status}><select id="status" value={values.status} onChange={set('status')} aria-invalid={Boolean(errors.status)}>{INITIAL_STATUS_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></Field><p className="form-aside">A Draft is a complete saved entry. You can edit and submit it later without changing its assigned number.</p></div>}
      </section>
      <div className="form-actions"><Link className="button button-quiet" to={backTo}><ArrowLeft size={15} /> Cancel</Link>{editId ? <button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save draft changes'}</button> : <><button className="button button-secondary" type="button" disabled={busy} onClick={(event) => submit(event, true)}>{busy ? 'Saving…' : 'Save as draft'}</button><button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save record'} <ArrowRight size={16} /></button></>}</div>
      <p className="form-privacy-note">The case number, barangay, creator, and creation time are assigned by the record service and cannot be edited here.</p>
    </form>
  </div>;
}