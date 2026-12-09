import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import App from '../src/App.jsx';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const superadmin = { id: 9, username: 'demo_super', display_name: 'Demo Superadmin', role: 'superadmin', barangay: null, city: null, report_url: null };
const admins = [{ id: 4, username: 'demo_a', display_name: 'Demo Staff A', is_active: true, created_at: '2026-01-01T00:00:00.000Z', barangay: { id: 36, name: 'Lahug', city_name: 'Cebu City' } }];
const barangays = [{ id: 36, name: 'Lahug', slug: 'cebu-city-lahug', city_name: 'Cebu City', active_admins: 1 }, { id: 81, name: 'Agus', slug: 'lapu-lapu-city-agus', city_name: 'Lapu-Lapu City', active_admins: 0 }];

function CurrentPath() { return <output data-testid="path">{useLocation().pathname}</output>; }

describe('superadmin workspace', () => {
  it('lands on the administrators page, hides barangay pages, and creates an admin for a chosen barangay', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, options = {}) => {
      const path = String(url);
      const json = (data, status = 200) => new Response(JSON.stringify({ data }), { status });
      if (path.endsWith('/auth/csrf')) return json({ csrf_token: 't' });
      if (path.endsWith('/auth/me')) return json({ user: superadmin, csrf_token: 't' });
      if (path.endsWith('/superadmin/barangays')) return json(barangays);
      if (path.endsWith('/superadmin/admins') && options.method === 'POST') return json({ ...admins[0], id: 5, username: 'agus.admin', barangay: { id: 81, name: 'Agus', city_name: 'Lapu-Lapu City' } }, 201);
      if (path.endsWith('/superadmin/admins')) return json(admins);
      return new Response(JSON.stringify({ error: { code: 'FORBIDDEN', message: 'Forbidden' } }), { status: 403 });
    });
    render(<MemoryRouter initialEntries={['/']}><CurrentPath /><App /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Administrators', level: 1 })).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent('/superadmin');
    expect(screen.queryByRole('link', { name: /blotter records/i })).not.toBeInTheDocument();
    expect(await screen.findByText('demo_a')).toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox', { name: /barangay/i }), '81');
    await user.type(screen.getByRole('textbox', { name: /username/i }), 'agus.admin');
    await user.type(screen.getByRole('textbox', { name: /display name/i }), 'Agus Admin');
    await user.type(screen.getByLabelText(/temporary password/i), 'correct-horse-1');
    await user.click(screen.getByRole('button', { name: 'Create administrator' }));
    expect(await screen.findByText(/created agus\.admin for agus, lapu-lapu city/i)).toBeInTheDocument();
    const post = fetchMock.mock.calls.find(([, options]) => options?.method === 'POST');
    expect(JSON.parse(post[1].body)).toEqual({ barangay_id: 81, username: 'agus.admin', display_name: 'Agus Admin', password: 'correct-horse-1' });
  }, 15000);
});
