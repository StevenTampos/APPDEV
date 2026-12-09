import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../src/App.jsx';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const user = { id: 1, username: 'demo_a', display_name: 'Demo', role: 'admin', barangay: { id: 1, name: 'Lahug', code: 'CEB036', slug: 'cebu-city-lahug' }, city: { id: 1, name: 'Cebu City' } };

function renderOverview(counts) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const path = String(url);
    if (path.endsWith('/auth/csrf')) return new Response(JSON.stringify({ data: { csrf_token: 't' } }), { status: 200 });
    if (path.endsWith('/auth/me')) return new Response(JSON.stringify({ data: { user, csrf_token: 't' } }), { status: 200 });
    if (path.endsWith('/overview')) return new Response(JSON.stringify({ data: counts }), { status: 200 });
    return new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Not found' } }), { status: 404 });
  });
  return render(<MemoryRouter initialEntries={['/']}><App /></MemoryRouter>);
}

describe('desk analytics', () => {
  it('computes the settlement rate and percentages, and draws only non-zero segments', async () => {
    const { container } = renderOverview({ total_blotters: 8, pending_lupon: 4, settled_at_desk: 2, referred_to_pnp: 2, unresolved: 0, pending_reports: 1 });
    expect(await screen.findByText('25% Desk Settlement Rate')).toBeInTheDocument();
    const bars = within(screen.getByRole('list', { name: /cases by status/i }));
    expect(bars.getByText('Pending Lupon').closest('li')).toHaveTextContent('4 (50%)');
    expect(bars.getByText('Unresolved').closest('li')).toHaveTextContent('0 (0%)');
    expect(container.querySelectorAll('.analytics-segment')).toHaveLength(3);
  });

  it('shows zeros and no ring segments when a barangay has no cases', async () => {
    const { container } = renderOverview({ total_blotters: 0, pending_lupon: 0, settled_at_desk: 0, referred_to_pnp: 0, unresolved: 0, pending_reports: 0 });
    expect(await screen.findByText('0% Desk Settlement Rate')).toBeInTheDocument();
    expect(container.querySelectorAll('.analytics-segment')).toHaveLength(0);
    expect(screen.getByText('Total blotters')).toBeInTheDocument();
  });
});
