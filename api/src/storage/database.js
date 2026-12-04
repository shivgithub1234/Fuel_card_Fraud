import pg from "pg";
import { createClient } from "@clickhouse/client";
const clickTime = (t) =>
  new Date(t).toISOString().replace("T", " ").replace("Z", "");
const joined = `SELECT e.*, row_to_json(t) AS transaction, row_to_json(v) AS vehicle, row_to_json(s) AS station FROM exceptions e JOIN transactions t ON t.id=e.transaction_id JOIN vehicles v ON v.id=t.vehicle_id JOIN stations s ON s.id=t.station_id`;
export class DatabaseStore {
  constructor() {
    this.mode = "database";
    this.pg = new pg.Pool({
      connectionString:
        process.env.DATABASE_URL ??
        "postgres://fuel:local_demo_only@localhost:5432/fuel_fraud",
      max: 10,
    });
    this.ch = createClient({
      url: process.env.CLICKHOUSE_URL ?? "http://localhost:8123",
      username: process.env.CLICKHOUSE_USER ?? "fuel",
      password: process.env.CLICKHOUSE_PASSWORD ?? "local_demo_only",
      database: process.env.CLICKHOUSE_DATABASE ?? "fuel_fraud",
      request_timeout: 60000,
    });
  }
  async health() {
    await this.pg.query("SELECT 1");
    const p = await this.ch.ping();
    if (!p.success) throw new Error("ClickHouse unavailable");
    return true;
  }
  async close() {
    await Promise.all([this.pg.end(), this.ch.close()]);
  }
  async references(type) {
    if (!["vehicles", "stations"].includes(type))
      throw new Error("Invalid reference");
    return (await this.pg.query(`SELECT * FROM ${type} ORDER BY id`)).rows;
  }
  async transactions() {
    return (
      await this.pg.query("SELECT * FROM transactions ORDER BY vehicle_id,ts")
    ).rows.map((t) => ({ ...t, ts: t.ts.toISOString() }));
  }
  async telemetry(vehicleId, from, to) {
    const result = await this.ch.query({
      query: `SELECT vehicle_id, formatDateTime(ts, '%Y-%m-%dT%H:%i:%S.000Z', 'UTC') AS timestamp, lat, lon, speed_kmh, fuel_level_l, ignition FROM telemetry WHERE vehicle_id={vehicle:UInt32} AND ts BETWEEN {from:DateTime64(3)} AND {to:DateTime64(3)} ORDER BY ts`,
      query_params: {
        vehicle: vehicleId,
        from: clickTime(from),
        to: clickTime(to),
      },
      format: "JSONEachRow",
    });
    return (await result.json()).map(({ timestamp, ...p }) => ({
      ...p,
      ts: timestamp,
    }));
  }
  async chartTelemetry(vehicleId, from, to) {
    const result = await this.ch.query({
      query: `SELECT vehicle_id, formatDateTime(toStartOfInterval(ts, INTERVAL 30 SECOND), '%Y-%m-%dT%H:%i:%S.000Z', 'UTC') AS timestamp, avg(lat) AS lat, avg(lon) AS lon, avg(fuel_level_l) AS fuel_level_l, avg(speed_kmh) AS speed_kmh FROM telemetry WHERE vehicle_id={vehicle:UInt32} AND ts BETWEEN {from:DateTime64(3)} AND {to:DateTime64(3)} GROUP BY vehicle_id, toStartOfInterval(ts, INTERVAL 30 SECOND) ORDER BY timestamp`,
      query_params: {
        vehicle: vehicleId,
        from: clickTime(from),
        to: clickTime(to),
      },
      format: "JSONEachRow",
    });
    return (await result.json()).map(({ timestamp, ...p }) => ({
      ...p,
      ts: timestamp,
    }));
  }
  async list(f) {
    const values = [],
      parts = [];
    const add = (column, value) => {
      values.push(value);
      parts.push(`${column}=$${values.length}`);
    };
    if (f.rule) add("e.rule", f.rule);
    if (f.status) add("e.status", f.status);
    if (f.severity) add("e.severity", f.severity);
    if (f.vehicle) add("t.vehicle_id", f.vehicle);
    if (f.from) {
      values.push(f.from);
      parts.push(`t.ts >= $${values.length}`);
    }
    if (f.to) {
      values.push(f.to);
      parts.push(`t.ts <= $${values.length}`);
    }
    const where = parts.length ? ` WHERE ${parts.join(" AND ")}` : "";
    const total = Number(
      (
        await this.pg.query(
          `SELECT count(*) FROM exceptions e JOIN transactions t ON t.id=e.transaction_id${where}`,
          values,
        )
      ).rows[0].count,
    );
    const rows = await this.pg.query(
      `${joined}${where} ORDER BY CASE e.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END,t.ts DESC,e.id LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, f.limit, (f.page - 1) * f.limit],
    );
    return { items: rows.rows, total, page: f.page, limit: f.limit };
  }
  async summary() {
    const {
      rows: [s],
    } = await this.pg.query(
      `SELECT (SELECT count(*)::int FROM exceptions WHERE status='open') AS open, (SELECT count(*)::int FROM exceptions) AS total, (SELECT count(*)::int FROM transactions) AS transactions, (SELECT count(*)::int FROM assessments WHERE data_quality<>'complete') AS data_gaps, count(*)::int AS flagged_transactions, coalesce(sum(litres),0)::float8 AS litres_at_risk, coalesce(sum(amount_inr),0)::float8 AS amount_at_risk FROM transactions WHERE id IN (SELECT transaction_id FROM exceptions WHERE status='open')`,
    );
    s.by_rule = Object.fromEntries(
      (
        await this.pg.query(
          "SELECT rule,count(*)::int AS n FROM exceptions WHERE status='open' GROUP BY rule",
        )
      ).rows.map((r) => [r.rule, r.n]),
    );
    return s;
  }
  async detail(id) {
    const e = (await this.pg.query(`${joined} WHERE e.id=$1`, [id])).rows[0];
    if (!e) return null;
    e.related = (
      await this.pg.query(
        "SELECT * FROM exceptions WHERE transaction_id=$1 ORDER BY rule",
        [e.transaction_id],
      )
    ).rows;
    e.assessment = (
      await this.pg.query("SELECT * FROM assessments WHERE transaction_id=$1", [
        e.transaction_id,
      ])
    ).rows[0];
    return e;
  }
  async update(id, status) {
    const r = await this.pg.query(
      "UPDATE exceptions SET status=$2,reviewed_at=now() WHERE id=$1 RETURNING id",
      [id, status],
    );
    return r.rowCount ? this.detail(id) : null;
  }
  async startRun(r) {
    await this.pg.query(
      "INSERT INTO detection_runs(id,started_at) VALUES($1,$2)",
      [r.id, r.started_at],
    );
  }
  async finishRun(run, results) {
    const c = await this.pg.connect();
    try {
      await c.query("BEGIN");
      for (const { transaction: t, result: r } of results) {
        await c.query(
          "INSERT INTO assessments(transaction_id,data_quality,missing,run_id) VALUES($1,$2,$3,$4) ON CONFLICT(transaction_id) DO UPDATE SET data_quality=excluded.data_quality,missing=excluded.missing,run_id=excluded.run_id",
          [t.id, r.data_quality, JSON.stringify(r.missing), run.id],
        );
        await c.query(
          "DELETE FROM exceptions WHERE transaction_id=$1 AND NOT(rule=ANY($2::text[]))",
          [t.id, r.flags.map((f) => f.rule)],
        );
        for (const f of r.flags)
          await c.query(
            `INSERT INTO exceptions(id,transaction_id,rule,severity,evidence,explanation,run_id) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(transaction_id,rule) DO UPDATE SET severity=excluded.severity,evidence=excluded.evidence,explanation=excluded.explanation,run_id=excluded.run_id`,
            [
              `${t.id}-${f.rule}`,
              t.id,
              f.rule,
              f.severity,
              JSON.stringify(f.evidence),
              f.explanation,
              run.id,
            ],
          );
      }
      await c.query(
        "UPDATE detection_runs SET status='completed',finished_at=$2,txns_checked=$3,exceptions_raised=$4,data_gaps=$5,duration_ms=$6 WHERE id=$1",
        [
          run.id,
          run.finished_at,
          run.txns_checked,
          run.exceptions_raised,
          run.data_gaps,
          run.duration_ms,
        ],
      );
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  async failRun(r) {
    await this.pg.query(
      "UPDATE detection_runs SET status='failed',finished_at=$2,error=$3 WHERE id=$1",
      [r.id, r.finished_at, r.error],
    );
  }
  async recentRuns() {
    return (
      await this.pg.query(
        "SELECT * FROM detection_runs ORDER BY started_at DESC LIMIT 20",
      )
    ).rows;
  }
  async withRunLock(fn) {
    const c = await this.pg.connect();
    let locked = false;
    try {
      locked = (await c.query("SELECT pg_try_advisory_lock(871234) AS locked"))
        .rows[0].locked;
      if (!locked)
        throw Object.assign(new Error("Detection is already running"), {
          status: 409,
        });
      return await fn();
    } finally {
      if (locked) await c.query("SELECT pg_advisory_unlock(871234)");
      c.release();
    }
  }
}
