import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import App from '../src/App.jsx';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const member = { id: 5, name: 'Kgd. Synthetic', schedule: 'Mon/Wed, 8–12', is_active: true };
const blotter = {
  id: 7, case_id: 'BLOT-DEMO-2026-00007', status: 'pending_lupon', version: 1, source: 'walk_in', incident_type: 'others', incident_datetime: '2026-01-01T00:00:00.000Z',
  sitio: 'Sitio Sudlon', narrative: 'Synthetic.', complainant_name: 'Synthetic', complainant_resident_status: 'unknown', respondent_unknown: true, respondent_resident_status: 'unknown', lupon_member: null,
};

function renderAs(role, path, { record = blotter } = {}) {
  const user = { id: 1, username: 'demo', display_name: 'Demo', role, barangay: { id: 1, name: 'Lahug', code: 'CEB036', slug: 'cebu-city-lahug' }, city: { id: 1, name: 'Cebu City' } };
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options = {}) => {
    const url = String(input);
    const json = (data, status = 200) => new Response(JSON.stringify({ data }), { status });
    if (url.endsWith('/auth/csrf')) return json({ csrf_token: 't' });
    if (url.endsWith('/auth/me')) return json({ user, csrf_token: 't' });
    if (url.endsWith('/lupon-members')) return options.method === 'POST' ? json(member, 201) : json([member]);
    if (url.endsWith('/lupon-member')) return json({ ...record, version: 2, lupon_member: member });
    if (url.endsWith('/events')) return json([]);
    if (url.endsWith('/blotters/7')) return json(record);
    return new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Not found' } }), { status: 404 });
  });
  render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
  return fetchMock;
}

describe('Lupon members', () => {
  it('lets staff assign a member to a Pending Lupon case and shows who to meet', async () => {
    const user = userEvent.setup();
    const fetchMock = renderAs('staff', '/blotters/7');
    expect(await screen.findByText('No one assigned yet.')).toBeInTheDocument();
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Member to meet' }), '5');
    await user.click(screen.getByRole('button', { name: 'Save Lupon member' }));
    expect(await screen.findByText('Kgd. Synthetic', { selector: 'strong' })).toBeInTheDocument();
    const patch = fetchMock.mock.calls.find(([, options]) => options?.method === 'PATCH');
    expect(JSON.parse(patch[1].body)).toEqual({ lupon_member_id: 5, expected_version: 1 });
  });

  it('hides the panel on cases that never went to the Lupon', async () => {
    renderAs('staff', '/blotters/7', { record: { ...blotter, status: 'settled_at_desk' } });
    expect(await screen.findByRole('heading', { name: blotter.case_id })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Lupon member' })).not.toBeInTheDocument();
  });

  it('lets administrators add members but shows desk staff a read-only list', async () => {
    const user = userEvent.setup();
    const fetchMock = renderAs('admin', '/lupon-members');
    await user.type(await screen.findByLabelText(/^name/i), 'Kgd. Synthetic');
    await user.click(screen.getByRole('button', { name: 'Add member' }));
    expect(await screen.findByText('Enter when the member is at the hall')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^schedule/i), 'Mon/Wed, 8–12');
    await user.click(screen.getByRole('button', { name: 'Add member' }));
    expect(await screen.findByText('Added Kgd. Synthetic.')).toBeInTheDocument();
    const post = fetchMock.mock.calls.find(([, options]) => options?.method === 'POST');
    expect(JSON.parse(post[1].body)).toEqual({ name: 'Kgd. Synthetic', schedule: 'Mon/Wed, 8–12' });

    cleanup(); vi.restoreAllMocks();
    renderAs('staff', '/lupon-members');
    expect(await screen.findByText('Kgd. Synthetic')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add member|edit|archive/i })).not.toBeInTheDocument();
  });
});
