import { lazy, Suspense, useEffect, useState } from "react";
import {
  Activity,
  ArrowDownLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Database,
  Droplets,
  Fuel,
  LayoutDashboard,
  MapPin,
  Play,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Wallet,
  X,
} from "lucide-react";
import { api, labels, money, number, date } from "./api.js";
const Evidence = lazy(() => import("./Evidence.jsx"));
const emptyFilters = {
  rule: "",
  vehicle: "",
  severity: "",
  status: "open",
  from: "",
  to: "",
};
export default function App() {
  const [view, setView] = useState("exceptions"),
    [config, setConfig] = useState(null),
    [vehicles, setVehicles] = useState([]),
    [summary, setSummary] = useState(null),
    [data, setData] = useState({ items: [], total: 0 }),
    [runs, setRuns] = useState([]);
  const [filters, setFilters] = useState(emptyFilters),
    [page, setPage] = useState(1),
    [revision, setRevision] = useState(0),
    [selected, setSelected] = useState(null),
    [loading, setLoading] = useState(true),
    [running, setRunning] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  useEffect(() => {
    api("/config")
      .then(setConfig)
      .catch((e) => setError(e.message));
    api("/vehicles")
      .then(setVehicles)
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ page: String(page), limit: "12" });
    Object.entries(filters).forEach(([k, v]) => {
      if (v)
        params.set(
          k,
          k === "from"
            ? `${v}T00:00:00+05:30`
            : k === "to"
              ? `${v}T23:59:59.999+05:30`
              : v,
        );
    });
    const opts = { signal: controller.signal };
    Promise.all([
      api(`/exceptions?${params}`, opts),
      api("/exceptions/summary", opts),
      api("/detection/runs", opts),
    ])
      .then(([d, s, r]) => {
        setData(d);
        setSummary(s);
        setRuns(r);
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [filters, page, revision]);
  function filter(key, value) {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
  }
  async function detect() {
    setRunning(true);
    setError("");
    try {
      const run = await api("/detection/run", { method: "POST" });
      setNotice(
        `Detection complete · ${number(run.txns_checked)} purchases checked · ${run.exceptions_raised} flags found`,
      );
      setRevision((r) => r + 1);
    } catch (e) {
      setError(e.message);
    } finally {
      setRunning(false);
    }
  }
  const last = runs.find((r) => r.status === "completed");
  return (
    <div className="shell">
      <aside className="sidebar">
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            setView("exceptions");
          }}
        >
          <span className="brand-icon">
            <Fuel size={23} />
          </span>
          FuelGuard<span className="brand-dot">.</span>
        </a>
        <div className="workspace">
          <span className="workspace-avatar">N</span>
          <div>
            Northstar Fleet<small>Demo workspace</small>
          </div>
          <span className="workspace-count">{vehicles.length || "—"}</span>
        </div>
        <p className="nav-label">WORKSPACE</p>
        <nav aria-label="Main navigation">
          <button
            className={view === "exceptions" ? "nav-item active" : "nav-item"}
            onClick={() => setView("exceptions")}
          >
            <LayoutDashboard size={18} />
            Exceptions<span>{summary?.open ?? "—"}</span>
          </button>
          <button
            className={view === "runs" ? "nav-item active" : "nav-item"}
            onClick={() => setView("runs")}
          >
            <Activity size={18} />
            Detection runs
          </button>
          <button
            className={view === "data" ? "nav-item active" : "nav-item"}
            onClick={() => setView("data")}
          >
            <Database size={18} />
            Data & rules
          </button>
        </nav>
        <div className="sidebar-bottom">
          <div className="monitor-card">
            <span className="pulse" />
            Evidence-led review
            <p>
              Every flag connects a purchase to what the vehicle actually did.
            </p>
          </div>
          <div className="profile">
            <span>NF</span>
            <div>
              Fleet operations<small>Simulation environment</small>
            </div>
            <ShieldCheck size={18} />
          </div>
        </div>
      </aside>
      <main>
        <header className="topbar">
          <div>
            Workspace <ChevronRight size={14} />
            <strong>
              {view === "exceptions"
                ? "Exceptions"
                : view === "runs"
                  ? "Detection runs"
                  : "Data & rules"}
            </strong>
          </div>
          <span className="environment">
            <span className="pulse" />
            SIMULATED DATA
          </span>
        </header>
        <div className="content">
          <div className="page-heading">
            <div>
              <p className="eyebrow">FUEL INTELLIGENCE</p>
              <h1>
                {view === "exceptions"
                  ? "Every litre accounted for."
                  : view === "runs"
                    ? "Detection activity."
                    : "Built on evidence."}
              </h1>
              <p className="subtitle">
                {view === "exceptions"
                  ? "Spot unusual purchases. Follow the evidence. Take action."
                  : view === "runs"
                    ? "An audit trail of every detection pass across your fleet."
                    : "Two data sources. Four explainable rules. One clearer picture."}
              </p>
            </div>
            <button className="primary" onClick={detect} disabled={running}>
              <Play size={16} className={running ? "spin" : ""} />
              {running ? "Checking purchases…" : "Run detection"}
            </button>
          </div>
          {error && (
            <div className="banner error" role="alert">
              {error}
              <button
                aria-label="Retry loading"
                onClick={() => setRevision((r) => r + 1)}
              >
                <RefreshCw size={16} />
              </button>
            </div>
          )}
          {notice && (
            <div className="banner success" role="status">
              <Check size={17} />
              {notice}
              <button
                aria-label="Dismiss notification"
                onClick={() => setNotice("")}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {config?.write_key_required && (
            <div className="key-setting">
              <label>
                Write API key{" "}
                <input
                  type="password"
                  placeholder="Required for detection and review"
                  onChange={(e) =>
                    sessionStorage.setItem("fuel-write-key", e.target.value)
                  }
                  defaultValue={sessionStorage.getItem("fuel-write-key") ?? ""}
                />
              </label>
            </div>
          )}
          {view === "exceptions" && (
            <>
              <div className="stats">
                <Stat
                  title="Open exceptions"
                  value={summary?.open ?? "—"}
                  note={`${summary?.flagged_transactions ?? 0} unique purchases to review`}
                  icon={<ShieldCheck />}
                  color="amber"
                />
                <Stat
                  title="Fuel at risk"
                  value={summary ? `${number(summary.litres_at_risk)} L` : "—"}
                  note="Volume on flagged purchases"
                  icon={<Droplets />}
                  color="blue"
                />
                <Stat
                  title="Spend at risk"
                  value={summary ? money(summary.amount_at_risk) : "—"}
                  note="Each purchase counted once"
                  icon={<Wallet />}
                  color="purple"
                />
                <Stat
                  title="Purchases analysed"
                  value={summary ? number(summary.transactions) : "—"}
                  note={`${summary?.data_gaps ?? 0} with incomplete telemetry`}
                  icon={<Activity />}
                  color="green"
                />
              </div>
              <div className="rule-strip">
                <span className="strip-label">OPEN BY RULE</span>
                {Object.entries(labels).map(([key, label]) => (
                  <button
                    key={key}
                    className={
                      filters.rule === key ? "rule-chip chosen" : "rule-chip"
                    }
                    onClick={() =>
                      filter("rule", filters.rule === key ? "" : key)
                    }
                  >
                    {label}
                    <b>{summary?.by_rule?.[key] ?? 0}</b>
                  </button>
                ))}
              </div>
              <section className="panel">
                <div className="panel-title">
                  <div>
                    <h2>
                      Exception inbox{" "}
                      <span className="count">{data.total}</span>
                    </h2>
                    <p>
                      Flagged purchases with the context you need to
                      investigate.
                    </p>
                  </div>
                  <span className="last-run">
                    <span className="pulse" />
                    {last
                      ? `Checked ${date(last.finished_at)} IST`
                      : "Awaiting first run"}
                  </span>
                </div>
                <div className="filters">
                  <SlidersHorizontal size={17} />
                  <Select
                    label="Rule"
                    value={filters.rule}
                    onChange={(v) => filter("rule", v)}
                    options={Object.entries(labels)}
                    empty="All rules"
                  />
                  <Select
                    label="Vehicle"
                    value={filters.vehicle}
                    onChange={(v) => filter("vehicle", v)}
                    options={vehicles.map((v) => [v.id, v.plate])}
                    empty="All vehicles"
                  />
                  <Select
                    label="Severity"
                    value={filters.severity}
                    onChange={(v) => filter("severity", v)}
                    options={["critical", "high", "medium"].map((s) => [s, s])}
                    empty="All severities"
                  />
                  <Select
                    label="Status"
                    value={filters.status}
                    onChange={(v) => filter("status", v)}
                    options={["open", "confirmed", "dismissed"].map((s) => [
                      s,
                      s,
                    ])}
                    empty="All statuses"
                  />
                  <input
                    aria-label="From date"
                    type="date"
                    value={filters.from}
                    onChange={(e) => filter("from", e.target.value)}
                  />
                  <span className="date-to">to</span>
                  <input
                    aria-label="To date"
                    type="date"
                    value={filters.to}
                    onChange={(e) => filter("to", e.target.value)}
                  />
                  <button
                    className="text-button"
                    onClick={() => {
                      setFilters(emptyFilters);
                      setPage(1);
                    }}
                  >
                    Reset
                  </button>
                </div>
                <div className="table-wrap" aria-busy={loading}>
                  <table>
                    <thead>
                      <tr>
                        <th>EXCEPTION / VEHICLE</th>
                        <th>
                          STATION & TIME <small>IST</small>
                        </th>
                        <th>PURCHASE</th>
                        <th>SEVERITY</th>
                        <th>STATUS</th>
                        <th>
                          <span className="sr-only">Evidence</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {!loading &&
                        data.items.map((e) => (
                          <tr key={e.id}>
                            <td>
                              <button
                                className="row-title"
                                onClick={() => setSelected(e.id)}
                              >
                                <span className={`rule-icon ${e.rule}`}>
                                  <RuleIcon rule={e.rule} />
                                </span>
                                <span>
                                  {labels[e.rule]}
                                  <small>
                                    {e.vehicle.plate}{" "}
                                    <span className="middot">·</span> #
                                    {e.transaction.id}
                                  </small>
                                </span>
                              </button>
                            </td>
                            <td>
                              <strong className="station">
                                {e.station.name}
                              </strong>
                              <small>{date(e.transaction.ts)}</small>
                            </td>
                            <td>
                              <strong>
                                {number(e.transaction.litres)} L{" "}
                                <span className="fuel-type">
                                  {e.transaction.fuel_type}
                                </span>
                              </strong>
                              <small>{money(e.transaction.amount_inr)}</small>
                            </td>
                            <td>
                              <span className={`badge ${e.severity}`}>
                                <i />
                                {e.severity}
                              </span>
                            </td>
                            <td>
                              <span className={`status ${e.status}`}>
                                {e.status}
                              </span>
                            </td>
                            <td>
                              <button
                                className="arrow-button"
                                aria-label={`View evidence for purchase ${e.transaction.id}: ${labels[e.rule]}`}
                                onClick={() => setSelected(e.id)}
                              >
                                <ArrowRight size={18} />
                              </button>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                  {loading ? (
                    <div className="empty">
                      <RefreshCw className="spin" />
                      Loading exceptions…
                    </div>
                  ) : (
                    !data.items.length && (
                      <div className="empty">
                        <ShieldCheck size={30} />
                        <h3>No exceptions in this view</h3>
                        <p>
                          Try changing your filters or run detection to check
                          purchases.
                        </p>
                      </div>
                    )
                  )}
                </div>
                <div className="table-footer">
                  <span>
                    {data.total
                      ? `${(page - 1) * 12 + 1}–${Math.min(page * 12, data.total)} of ${data.total} exceptions`
                      : "0 exceptions"}
                  </span>
                  <div>
                    <button
                      aria-label="Previous page"
                      disabled={page <= 1 || loading}
                      onClick={() => setPage((p) => p - 1)}
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <span>
                      Page {page} of {Math.max(1, Math.ceil(data.total / 12))}
                    </span>
                    <button
                      aria-label="Next page"
                      disabled={page * 12 >= data.total || loading}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>
                </div>
              </section>
              <div className="info-note">
                <CircleHelp size={16} />
                <p>
                  Flags indicate a purchase needs review, not proven fraud. Risk
                  totals cover open exceptions and count each purchase once.
                </p>
              </div>
            </>
          )}
          {view === "runs" && (
            <section className="panel">
              <div className="panel-title">
                <div>
                  <h2>Recent detection runs</h2>
                  <p>
                    Reruns refresh evidence and preserve your review decisions.
                  </p>
                </div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>STARTED (IST)</th>
                      <th>STATUS</th>
                      <th>CHECKED</th>
                      <th>FLAGS</th>
                      <th>DATA GAPS</th>
                      <th>DURATION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runs.map((r) => (
                      <tr key={r.id}>
                        <td>{date(r.started_at)}</td>
                        <td>
                          <span className="status">{r.status}</span>
                        </td>
                        <td>{number(r.txns_checked)}</td>
                        <td>{r.exceptions_raised}</td>
                        <td>{r.data_gaps}</td>
                        <td>{number(r.duration_ms ?? 0)} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!runs.length && (
                  <div className="empty">No detection runs yet.</div>
                )}
              </div>
            </section>
          )}
          {view === "data" && (
            <div className="data-grid">
              <section className="panel text-panel">
                <span className="eyebrow">THE DATA</span>
                <h2>One purchase. Two perspectives.</h2>
                <p>
                  Fuel-card transactions record what was paid for. GPS and
                  fuel-level readings show where the assigned vehicle was and
                  whether its tank filled.
                </p>
                <div className="source">
                  <Database />
                  PostgreSQL
                  <span>Vehicles, cards, stations, purchases & reviews</span>
                </div>
                <div className="source">
                  <Activity />
                  ClickHouse
                  <span>GPS & fuel readings, ordered by vehicle and time</span>
                </div>
                <p className="data-note">
                  Current storage:{" "}
                  <b>
                    {config?.storage === "memory"
                      ? "In-memory demo (resets on restart)"
                      : "PostgreSQL + ClickHouse"}
                  </b>
                  . All records are synthetic. No real driver data is used.
                </p>
              </section>
              <section className="panel text-panel">
                <span className="eyebrow">THE RULES</span>
                <h2>Explainable by design.</h2>
                <ul className="rules-list">
                  <li>
                    <b>Location mismatch</b>Nearest GPS ping within ±5 minutes
                    is more than 1 km from the station.
                  </li>
                  <li>
                    <b>Over capacity</b>Litres purchased exceed the vehicle’s
                    full tank capacity.
                  </li>
                  <li>
                    <b>No fuel rise</b>Median rise is below both 50% of
                    purchased litres and 5 L. Compares −10 to 0 minutes with +10
                    to +30 minutes.
                  </li>
                  <li>
                    <b>Wrong fuel</b>Purchased fuel differs from the vehicle’s
                    registered fuel type.
                  </li>
                </ul>
                <p className="data-note">
                  Multiple rules raise a purchase to critical. Insufficient
                  telemetry is recorded separately and never assumed to be
                  fraud.
                </p>
              </section>
            </div>
          )}
          <footer className="page-footer">
            <span>
              <ShieldCheck size={14} /> FuelGuard / Fleet intelligence
            </span>
            <span>
              Independent portfolio project · Not affiliated with Motorq
            </span>
          </footer>
        </div>
      </main>
      {selected && (
        <Suspense
          fallback={
            <div className="loading-overlay" role="status">
              Loading evidence…
            </div>
          }
        >
          <Evidence
            id={selected}
            onClose={() => setSelected(null)}
            onUpdated={() => {
              setRevision((r) => r + 1);
              setNotice("Review status updated.");
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
function Stat({ title, value, note, icon, color }) {
  return (
    <div className="stat">
      <div className="stat-top">
        <span>{title}</span>
        <span className={`stat-icon ${color}`}>{icon}</span>
      </div>
      <strong>{value}</strong>
      <p>{note}</p>
    </div>
  );
}
function Select({ label, value, onChange, options, empty }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">{empty}</option>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}
function RuleIcon({ rule }) {
  return rule === "location_mismatch" ? (
    <MapPin size={17} />
  ) : rule === "no_fuel_rise" ? (
    <ArrowDownLeft size={17} />
  ) : rule === "over_capacity" ? (
    <Droplets size={17} />
  ) : (
    <Fuel size={17} />
  );
}
