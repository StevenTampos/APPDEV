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

  const analytics = useMemo(() => {
    const blotters = Number(counts?.total_blotters || 0);
    const lupon = Number(counts?.pending_lupon || 0);
    const settled = Number(counts?.settled_at_desk || 0);
    const pnp = Number(counts?.referred_to_pnp || 0);
    const unresolved = Number(counts?.unresolved || 0);

    const items = [
      { key: 'settled_at_desk', label: 'Settled at Desk', value: settled },
      { key: 'pending_lupon', label: 'Pending Lupon', value: lupon },
      { key: 'referred_to_pnp', label: 'Referred to PNP', value: pnp },
      { key: 'unresolved', label: 'Unresolved', value: unresolved },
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

      {!loading && !error && (
        <section className="overview-section" aria-labelledby="analytics-heading">
          <div className="section-heading">
            <div>
              <h2 id="analytics-heading">Desk analytics</h2>
              <p>Case disposition breakdown and amicable settlement efficiency.</p>
            </div>
            <span className="analytics-rate">{analytics.settlementRate}% Desk Settlement Rate</span>
          </div>

          <div className="analytics-grid">
            <div className="analytics-donut">
              <svg width="144" height="144" viewBox="0 0 132 132" aria-hidden="true">
                <circle className="analytics-track" cx="66" cy="66" r="50" />
                {/* Zero-count statuses are skipped: a zero-length dash with round caps would still draw a dot. */}
                {analytics.segments.filter((seg) => seg.value > 0).map((seg) => (
                  <circle
                    key={seg.key}
                    className={`analytics-segment analytics-${seg.key} ${hoveredSegment?.key === seg.key ? 'is-hovered' : ''}`}
                    cx="66"
                    cy="66"
                    r={seg.radius}
                    strokeDasharray={seg.strokeDasharray}
                    strokeDashoffset={seg.strokeDashoffset}
                    onMouseEnter={() => setHoveredSegment(seg)}
                    onMouseLeave={() => setHoveredSegment(null)}
                  />
                ))}
              </svg>
              <div className="analytics-center">
                <strong>{hoveredSegment ? hoveredSegment.value.toLocaleString() : analytics.blotters.toLocaleString()}</strong>
                <span>{hoveredSegment ? hoveredSegment.label : 'Total blotters'}</span>
              </div>
            </div>

            <ul className="analytics-bars" aria-label="Cases by status">
              {analytics.segments.map((seg) => (
                <li key={seg.key} onMouseEnter={() => setHoveredSegment(seg)} onMouseLeave={() => setHoveredSegment(null)}>
                  <div className="analytics-bar-label">
                    <span><span className={`analytics-dot analytics-${seg.key}`} aria-hidden="true" />{seg.label}</span>
                    <span className="analytics-bar-value">{seg.value.toLocaleString()} <span>({seg.pct}%)</span></span>
                  </div>
                  <div className="analytics-bar-track">
                    <div className={`analytics-bar-fill analytics-${seg.key}`} style={{ width: `${seg.pct}%` }} />
                  </div>
                </li>
              ))}
            </ul>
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