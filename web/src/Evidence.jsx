import { useEffect, useRef, useState } from "react";
import {
  MapContainer,
  TileLayer,
  Circle,
  CircleMarker,
  Polyline,
  Tooltip as MapTooltip,
  useMap,
} from "react-leaflet";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Legend,
} from "recharts";
import { Check, X, MapPin, Fuel, ArrowUpRight, RotateCcw } from "lucide-react";
import "leaflet/dist/leaflet.css";
import { api, labels, money, number, date } from "./api.js";
function Fit({ points }) {
  const map = useMap();
  useEffect(() => {
    map.invalidateSize();
    map.fitBounds(points, { padding: [35, 35], maxZoom: 14 });
  }, [map, points]);
  return null;
}
export default function Evidence({ id, onClose, onUpdated }) {
  const [detail, setDetail] = useState(null),
    [points, setPoints] = useState([]),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false),
    [tileError, setTileError] = useState(false);
  const dialog = useRef(null);
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      api(`/exceptions/${id}`, { signal: controller.signal }),
      api(`/exceptions/${id}/telemetry`, { signal: controller.signal }),
    ])
      .then(([d, t]) => {
        setDetail(d);
        setPoints(t.points);
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    return () => controller.abort();
  }, [id]);
  async function review(status) {
    setSaving(true);
    setError("");
    try {
      setDetail(
        await api(`/exceptions/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ status }),
        }),
      );
      onUpdated();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }
  const e = detail?.evidence,
    tx = detail?.transaction;
  const track = points.map((p) => [p.lat, p.lon]);
  const station = detail ? [detail.station.lat, detail.station.lon] : null;
  const nearest = e?.nearest ? [e.nearest.lat, e.nearest.lon] : null;
  const chart = tx
    ? points.map((p) => ({
        ...p,
        time: Date.parse(p.ts),
        expected:
          e.before_l === null
            ? null
            : Math.min(
                detail.vehicle.tank_capacity_l,
                e.before_l +
                  (Date.parse(p.ts) >= Date.parse(tx.ts) ? tx.litres : 0),
              ),
      }))
    : [];
  return (
    <dialog
      ref={dialog}
      className="evidence-dialog"
      onCancel={onClose}
      aria-labelledby="evidence-title"
    >
      <div className="dialog-header">
        <div>
          <span className="eyebrow">PURCHASE EVIDENCE</span>
          <h2 id="evidence-title">
            {detail ? labels[detail.rule] : "Loading evidence…"}
          </h2>
        </div>
        <button
          className="icon-button"
          aria-label="Close evidence"
          onClick={onClose}
        >
          <X />
        </button>
      </div>
      {error && (
        <div className="banner error" role="alert">
          {error}
        </div>
      )}
      {detail ? (
        <>
          <div className="evidence-subtitle">
            <span className={`badge ${detail.severity}`}>
              <i />
              {detail.severity}
            </span>
            <strong>{detail.vehicle.plate}</strong>
            <span>
              Purchase #{tx.id} · {date(tx.ts)} IST
            </span>
          </div>
          <div className="evidence-facts">
            <div>
              <span>Purchased</span>
              <strong>
                {tx.litres} L <small>{tx.fuel_type}</small>
              </strong>
            </div>
            <div>
              <span>Amount</span>
              <strong>{money(tx.amount_inr)}</strong>
            </div>
            <div>
              <span>Tank capacity</span>
              <strong>
                {detail.vehicle.tank_capacity_l} L{" "}
                <small>{detail.vehicle.fuel_type}</small>
              </strong>
            </div>
            <div>
              <span>Station</span>
              <strong>{detail.station.name}</strong>
            </div>
          </div>
          <div className="evidence-visuals">
            <section className="visual-panel">
              <div className="visual-heading">
                <h3>
                  <MapPin size={16} />
                  Location evidence
                </h3>
                <span>
                  {e.distance_m === null
                    ? "GPS unavailable"
                    : `${number(e.distance_m / 1000)} km away`}
                </span>
              </div>
              <div className="map">
                <MapContainer
                  center={station}
                  zoom={13}
                  scrollWheelZoom={false}
                  style={{ height: "100%", width: "100%" }}
                >
                  <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                    eventHandlers={{ tileerror: () => setTileError(true) }}
                  />
                  <Circle
                    center={station}
                    radius={1000}
                    pathOptions={{
                      color: "#0d9488",
                      weight: 1,
                      fillOpacity: 0.08,
                    }}
                  />
                  <CircleMarker
                    center={station}
                    radius={8}
                    pathOptions={{
                      color: "#fff",
                      weight: 3,
                      fillColor: "#0d9488",
                      fillOpacity: 1,
                    }}
                  >
                    <MapTooltip permanent direction="top">
                      Fuel station
                    </MapTooltip>
                  </CircleMarker>
                  {track.length > 0 && (
                    <Polyline
                      positions={track}
                      pathOptions={{ color: "#526ae8", weight: 3 }}
                    />
                  )}
                  {nearest && (
                    <>
                      <Polyline
                        positions={[station, nearest]}
                        pathOptions={{
                          color: "#df7a24",
                          weight: 2,
                          dashArray: "6 6",
                        }}
                      >
                        <MapTooltip permanent direction="center">
                          {number(e.distance_m / 1000)} km
                        </MapTooltip>
                      </Polyline>
                      <CircleMarker
                        center={nearest}
                        radius={8}
                        pathOptions={{
                          color: "#fff",
                          weight: 3,
                          fillColor: "#e58230",
                          fillOpacity: 1,
                        }}
                      >
                        <MapTooltip direction="top">
                          Closest vehicle ping · {date(e.nearest.ts)} IST
                        </MapTooltip>
                      </CircleMarker>
                    </>
                  )}
                  <Fit
                    points={[station, ...track, ...(nearest ? [nearest] : [])]}
                  />
                </MapContainer>
              </div>
              <div className="visual-caption">
                <span>
                  <i className="dot teal" />
                  Station + 1 km radius
                </span>
                <span>
                  <i className="dot orange" />
                  Nearest vehicle ping
                </span>
              </div>
              {tileError && (
                <p className="tile-notice">
                  Map tiles unavailable. Location markers and distance evidence
                  remain visible.
                </p>
              )}
            </section>
            <section className="visual-panel">
              <div className="visual-heading">
                <h3>
                  <Fuel size={16} />
                  Fuel-level evidence
                </h3>
                <span>
                  {e.rise_l === null
                    ? "Insufficient readings"
                    : `${number(e.rise_l)} L change`}
                </span>
              </div>
              <div className="chart">
                {chart.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={chart}
                      margin={{ top: 20, right: 20, left: -12, bottom: 5 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke="#e8edf2"
                      />
                      <XAxis
                        dataKey="time"
                        type="number"
                        domain={["dataMin", "dataMax"]}
                        tickFormatter={(t) =>
                          new Date(t).toLocaleTimeString("en-IN", {
                            hour: "2-digit",
                            minute: "2-digit",
                            timeZone: "Asia/Kolkata",
                          })
                        }
                        tick={{ fontSize: 10 }}
                        minTickGap={35}
                      />
                      <YAxis
                        domain={[0, detail.vehicle.tank_capacity_l]}
                        tick={{ fontSize: 11 }}
                        unit=" L"
                      />
                      <Tooltip
                        labelFormatter={(t) => `${date(t)} IST`}
                        formatter={(v, name) => [`${number(v)} L`, name]}
                      />
                      <Legend wrapperStyle={{ fontSize: 11, paddingTop: 10 }} />
                      <ReferenceLine
                        x={Date.parse(tx.ts)}
                        stroke="#df7a24"
                        strokeDasharray="4 4"
                        label={{
                          value: "Purchase",
                          fontSize: 10,
                          fill: "#b36521",
                        }}
                      />
                      <Line
                        name="Measured fuel"
                        dataKey="fuel_level_l"
                        stroke="#0d9488"
                        strokeWidth={2.5}
                        dot={false}
                        isAnimationActive={false}
                      />
                      <Line
                        name="Expected (tank-capped)"
                        dataKey="expected"
                        type="stepAfter"
                        stroke="#8c96ac"
                        strokeDasharray="5 5"
                        dot={false}
                        isAnimationActive={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="empty">
                    No readings in this evidence window.
                  </div>
                )}
              </div>
              <div className="visual-caption">
                Median before:{" "}
                {e.before_l === null
                  ? "unavailable"
                  : `${number(e.before_l)} L`}
                <span>
                  Median after:{" "}
                  {e.after_l === null
                    ? "unavailable"
                    : `${number(e.after_l)} L`}
                </span>
              </div>
            </section>
          </div>
          <section className="findings">
            <h3>What triggered this purchase?</h3>
            {detail.related.map((r) => (
              <div className="finding" key={r.id}>
                <span className="finding-icon">
                  <ArrowUpRight size={17} />
                </span>
                <div>
                  <strong>{labels[r.rule]}</strong>
                  <p>{r.explanation}</p>
                </div>
                <span className={`status ${r.status}`}>{r.status}</span>
              </div>
            ))}
            {detail.assessment?.missing?.length > 0 && (
              <p className="data-warning">
                Incomplete evidence: {detail.assessment.missing.join(", ")}.
                Rules requiring these readings were skipped.
              </p>
            )}
          </section>
          <div className="dialog-footer">
            <p>
              Reviewing <strong>{labels[detail.rule]}</strong> only.
              <br />
              <span>
                Other flags on this purchase keep their own review status.
              </span>
            </p>
            <div>
              <button
                className="secondary"
                disabled={saving || detail.status === "dismissed"}
                onClick={() => review("dismissed")}
              >
                <X size={16} />
                Dismiss
              </button>
              {detail.status !== "open" && (
                <button
                  className="secondary"
                  disabled={saving}
                  onClick={() => review("open")}
                >
                  <RotateCcw size={15} />
                  Reopen
                </button>
              )}
              <button
                className="primary"
                disabled={saving || detail.status === "confirmed"}
                onClick={() => review("confirmed")}
              >
                <Check size={16} />
                {detail.status === "confirmed"
                  ? "Confirmed"
                  : "Confirm exception"}
              </button>
            </div>
          </div>
        </>
      ) : (
        !error && (
          <div className="empty">
            Loading transaction, map and fuel readings…
          </div>
        )
      )}
    </dialog>
  );
}
