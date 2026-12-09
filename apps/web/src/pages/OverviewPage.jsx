import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, FilePlus2, RotateCw } from 'lucide-react';
import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';

const metrics = [
  ['total_blotters', 'Official blotters'],
  ['pending_lupon', 'Pending Lupon'],
  ['settled_at_desk', 'Settled at Desk'],
  ['referred_to_pnp', 'Referred to PNP'],
  ['unresolved', 'Unresolved'],
  ['pending_reports', 'Reports to review'],
];

export function OverviewPage() {
  const [counts, setCounts] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [hoveredSegment, setHoveredSegment] = useState(null);
  const { user } = useAuth();

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setCounts(await api.get('/overview'));
    } catch (cause) {
      setError(cause.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Compute live disposition breakdown & settlement rate from your /overview counts
  const analytics = useMemo(() => {
    const blotters = Number(counts?.total_blotters || 0);
    const lupon = Number(counts?.pending_lupon || 0);
    const settled = Number(counts?.settled_at_desk || 0);
    const pnp = Number(counts?.referred_to_pnp || 0);
    const unresolved = Number(counts?.unresolved || 0);

    const items = [
      { key: 'settled_at_desk', label: 'Settled at Desk', value: settled, color: '#246a4d' },
      { key: 'pending_lupon', label: 'Pending Lupon', value: lupon, color: '#d97706' },
      { key: 'referred_to_pnp', label: 'Referred to PNP', value: pnp, color: '#4f46e5' },
      { key: 'unresolved', label: 'Unresolved', value: unresolved, color: '#e11d48' },
    ];

    const totalCategorized = items.reduce((sum, i) => sum + i.value, 0);
    const denominator = totalCategorized > 0 ? totalCategorized : 1;
    const settlementRate = blotters > 0 ? Math.round((settled / blotters) * 100) : 0;

    const radius = 50;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;

    const segments = items.map((item) => {
      const ratio = item.value / denominator;
      const pct = totalCategorized > 0 ? Math.round(ratio * 100) : 0;
      const dash = totalCategorized > 0 ? Math.max(ratio * circumference - 2.5, 0) : 0;
      const segment = {
        ...item,
        pct,
        radius,
        strokeDasharray: `${dash} ${circumference}`,
        strokeDashoffset: -offset * circumference,
      };
      offset += ratio;
      return segment;
    });

    return { blotters, totalCategorized, settlementRate, segments };
  }, [counts]);

  return (
    <div className="page-wrap">
      <header className="page-heading overview-heading">
        <div>
          <p className="greeting">{user?.barangay?.name || 'Barangay workspace'}</p>
          <h1>Overview</h1>
          <p>Today’s desk, at a glance.</p>
        </div>
        <Link className="button button-primary" to="/blotters/new">
          <FilePlus2 size={17} /> Record an incident
        </Link>
      </header>

      {error && (
        <div className="notice notice-error" role="alert">
          <span>{error}</span>
          <button className="button button-quiet" onClick={load}>
            <RotateCw size={15} /> Try again
          </button>
        </div>
      )}

      <section className="overview-section" aria-labelledby="counts-heading">
        <div className="section-heading">
          <div>
            <h2 id="counts-heading">Case register</h2>
            <p>Live totals for this barangay. Drafts are excluded.</p>
          </div>
          {!loading && !error && (
            <span className="live-indicator">
              <span /> Current
            </span>
          )}
        </div>
        {loading ? (
          <div className="metric-skeleton" role="status">
            Loading case totals…
          </div>
        ) : (
          !error && (
            <div className="metric-grid">
              {metrics.map(([key, label]) => (
                <article
                  className={`metric-item ${key === 'pending_reports' ? 'metric-subtle' : ''}`}
                  key={key}
                >
                  <span>{label}</span>
                  <strong>{Number(counts?.[key] || 0).toLocaleString()}</strong>
                  {key === 'pending_reports' && (
                    <Link to="/resident-reports" aria-label="Review pending reports">
                      Open queue <ArrowUpRight size={13} />
                    </Link>
                  )}
                </article>
              ))}
            </div>
          )
        )}
      </section>

      {/* Desk Analytics Section (powered directly by live /overview totals) */}
      {!loading && !error && (
        <section className="overview-section" aria-labelledby="analytics-heading">
          <div className="section-heading">
            <div>
              <h2 id="analytics-heading">Desk analytics</h2>
              <p>Case disposition breakdown and amicable settlement efficiency.</p>
            </div>
            <span
              style={{
                fontSize: '0.78rem',
                fontWeight: 600,
                color: '#1e5b41',
                background: '#e8f3ee',
                padding: '0.28rem 0.65rem',
                borderRadius: '999px',
              }}
            >
              {analytics.settlementRate}% Desk Settlement Rate
            </span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: '1.5rem',
              alignItems: 'center',
              paddingTop: '0.5rem',
            }}
          >
            {/* Interactive Donut Chart */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
              <svg width="144" height="144" viewBox="0 0 132 132" style={{ transform: 'rotate(-90deg)' }}>
                <circle
                  cx="66"
                  cy="66"
                  r="50"
                  fill="transparent"
                  stroke="#e2e8f0"
                  strokeWidth="14"
                />
                {analytics.segments.map((seg) => (
                  <circle
                    key={seg.key}
                    cx="66"
                    cy="66"
                    r={seg.radius}
                    fill="transparent"
                    stroke={seg.color}
                    strokeWidth={hoveredSegment?.key === seg.key ? '17' : '14'}
                    strokeDasharray={seg.strokeDasharray}
                    strokeDashoffset={seg.strokeDashoffset}
                    strokeLinecap="round"
                    style={{ transition: 'stroke-width 0.15s ease', cursor: 'pointer' }}
                    onMouseEnter={() => setHoveredSegment(seg)}
                    onMouseLeave={() => setHoveredSegment(null)}
                  />
                ))}
              </svg>
              <div
                style={{
                  position: 'absolute',
                  textAlign: 'center',
                  pointerEvents: 'none',
                  maxWidth: '86px',
                }}
              >
                <strong style={{ display: 'block', fontSize: '1.35rem', lineHeight: 1.15 }}>
                  {hoveredSegment ? hoveredSegment.value.toLocaleString() : analytics.blotters.toLocaleString()}
                </strong>
                <span style={{ fontSize: '0.72rem', color: '#64748b', display: 'block', marginTop: '2px' }}>
                  {hoveredSegment ? hoveredSegment.label : 'Total blotters'}
                </span>
              </div>
            </div>

            {/* Horizontal Distribution Bars */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              {analytics.segments.map((seg) => (
                <div
                  key={seg.key}
                  onMouseEnter={() => setHoveredSegment(seg)}
                  onMouseLeave={() => setHoveredSegment(null)}
                  style={{ cursor: 'pointer' }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '0.84rem',
                      marginBottom: '0.3rem',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontWeight: 500 }}>
                      <span
                        style={{
                          width: '9px',
                          height: '9px',
                          borderRadius: '999px',
                          backgroundColor: seg.color,
                        }}
                      />
                      {seg.label}
                    </span>
                    <span style={{ fontWeight: 600 }}>
                      {seg.value.toLocaleString()}{' '}
                      <span style={{ color: '#64748b', fontWeight: 400 }}>({seg.pct}%)</span>
                    </span>
                  </div>
                  <div
                    style={{
                      height: '7px',
                      width: '100%',
                      backgroundColor: '#f1f5f9',
                      borderRadius: '999px',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        height: '100%',
                        width: `${seg.pct}%`,
                        backgroundColor: seg.color,
                        borderRadius: '999px',
                        transition: 'width 0.35s ease',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="overview-lower">
        <article className="welcome-note">
          <span className="welcome-mark">
            <FilePlus2 size={20} />
          </span>
          <div>
            <h2>Start with the record</h2>
            <p>
              Log a walk-in incident with its full details. A saved draft still needs all required information and
              receives its permanent case number.
            </p>
            <Link to="/blotters/new" className="text-link">
              Create a blotter <ArrowUpRight size={15} />
            </Link>
          </div>
        </article>
        <article className="public-link-panel">
          <div>
            <h2>Resident reporting</h2>
            <p>Share the public form for this barangay. Reports are stored for staff review.</p>
          </div>
          <Link className="button button-secondary" to="/resident-reports">
            Review reports
          </Link>
        </article>
      </section>
    </div>
  );
}