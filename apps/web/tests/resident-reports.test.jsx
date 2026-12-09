import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ResidentReportsPage } from '../src/features/reports/ResidentReportsPage.jsx';

const { scannerInstances, scanImage } = vi.hoisted(() => ({ scannerInstances: [], scanImage: vi.fn() }));
vi.mock('qr-scanner', () => ({
  default: class {
    constructor(video, onDecode) {
      this.video = video;
      this.onDecode = onDecode;
      scannerInstances.push(this);
    }

    start() { return Promise.resolve(); }
    stop() {}
    destroy() {}
    static scanImage = scanImage;
  },
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  scanImage.mockReset();
  scannerInstances.length = 0;
});

function listResponse({ page, status = 'pending_review', q = '' }) {
  const report = {
    id: status === 'approved' ? page + 10 : page,
    reference: status === 'approved' ? `RPT-approved-${q || 'all'}-${page}` : `RPT-pending-reference-${page}`,
    status,
    submitted_at: '2026-10-06T12:30:00.000Z',
    original: { reporter_name: q ? `Filtered ${q}` : `Synthetic Reporter ${page}`, incident_type: 'others' },
  };
  const total = q ? 1 : 21;
  return new Response(JSON.stringify({ data: [report], meta: { page, page_size: 20, total, total_pages: q ? 1 : 2 } }), { status: 200 });
}

function CurrentPath() {
  return <output>{useLocation().pathname}</output>;
}

function renderQueue() {
  return render(
    <MemoryRouter initialEntries={['/resident-reports']}>
      <CurrentPath />
      <Routes>
        <Route path="/resident-reports" element={<ResidentReportsPage />} />
        <Route path="/resident-reports/:id" element={<h1>Opened report</h1>} />
      </Routes>
    </MemoryRouter>
  );
}

describe('resident report queue', () => {
  it('loads the live queue on mount and fetches the next API page', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://localhost');
      return listResponse({
        page: Number(url.searchParams.get('page')) || 1,
        status: url.searchParams.get('status') || 'pending_review',
        q: url.searchParams.get('q') || '',
      });
    });
    const user = userEvent.setup();
    render(<MemoryRouter initialEntries={['/resident-reports']}><ResidentReportsPage /></MemoryRouter>);

    expect(await screen.findByText('RPT-pending-reference-1')).toBeInTheDocument();
    expect(screen.getByText('Synthetic Reporter 1')).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/api/resident-reports'), expect.any(Object)));
    expect(fetchMock.mock.calls[0][0]).toContain('page=1');

    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByText('RPT-pending-reference-2')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('page=2'))).toBe(true);
    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Approved' }));
    expect(await screen.findByText('RPT-approved-all-1')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Approved' })).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('status=approved') && String(url).includes('page=1'))).toBe(true);

    await user.type(screen.getByRole('textbox', { name: 'Search reference or reporter name' }), 'RPT-filtered');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('RPT-approved-RPT-filtered-1')).toBeInTheDocument();
    expect(screen.getByText('Filtered RPT-filtered')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 1')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('status=approved') && String(url).includes('q=RPT-filtered') && String(url).includes('page=1'))).toBe(true);
  });

  it('scans an uploaded acknowledgement QR and opens the tenant-matched report', async () => {
    const user = userEvent.setup();
    const reference = 'RPT-abcdefghijklmnopqrstuvwxyz123456';
    const report = { id: 42, reference, status: 'approved', submitted_at: '2026-10-06T12:30:00.000Z', original: { reporter_name: 'Synthetic Reporter', incident_type: 'others' } };
    scanImage.mockResolvedValueOnce({ data: reference });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://localhost');
      const q = url.searchParams.get('q');
      const status = url.searchParams.get('status');
      const reports = q === reference && status === 'approved' ? [report] : [];
      return new Response(JSON.stringify({ data: reports, meta: { page: 1, page_size: 20, total: reports.length, total_pages: reports.length ? 1 : 0 } }), { status: 200 });
    });
    renderQueue();
    await screen.findByRole('heading', { name: /no reports waiting for review/i });

    await user.upload(screen.getByLabelText(/upload acknowledgement qr image/i), new File(['synthetic QR'], 'ack.png', { type: 'image/png' }));

    expect(await screen.findByRole('heading', { name: 'Opened report' })).toBeInTheDocument();
    expect(screen.getByText('/resident-reports/42')).toBeInTheDocument();
    expect(scanImage).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes(`status=approved&q=${reference}`))).toBe(true);
  });

  it('uses the camera scanner to find reports in any review status', async () => {
    const user = userEvent.setup();
    const reference = 'RPT-abcdefghijklmnopqrstuvwxyz123456';
    const report = { id: 43, reference, status: 'rejected', submitted_at: '2026-10-06T12:30:00.000Z', original: { reporter_name: 'Synthetic Reporter', incident_type: 'others' } };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://localhost');
      const reports = url.searchParams.get('q') === reference && url.searchParams.get('status') === 'rejected' ? [report] : [];
      return new Response(JSON.stringify({ data: reports, meta: { page: 1, page_size: 20, total: reports.length, total_pages: reports.length ? 1 : 0 } }), { status: 200 });
    });
    renderQueue();
    await screen.findByRole('heading', { name: /no reports waiting for review/i });

    await user.click(screen.getByRole('button', { name: /start camera scanner/i }));
    await waitFor(() => expect(scannerInstances.length).toBeGreaterThan(0));
    scannerInstances.at(-1).onDecode({ data: reference });

    expect(await screen.findByRole('heading', { name: 'Opened report' })).toBeInTheDocument();
    expect(screen.getByText('/resident-reports/43')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes(`status=rejected&q=${reference}`))).toBe(true);
  });

  it('rejects QR codes that do not contain acknowledgement references', async () => {
    const user = userEvent.setup();
    scanImage.mockResolvedValueOnce({ data: 'https://example.test/report/other-data' });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ data: [], meta: { page: 1, page_size: 20, total: 0, total_pages: 0 } }), { status: 200 }));
    renderQueue();
    await screen.findByRole('heading', { name: /no reports waiting for review/i });

    await user.upload(screen.getByLabelText(/upload acknowledgement qr image/i), new File(['unexpected QR'], 'other.png', { type: 'image/png' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/does not contain a valid acknowledgement reference/i);
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
