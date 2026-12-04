import { createDataset, telemetryRows } from "../../../generator/data.js";
const within = (t, f) =>
  (!f.from || Date.parse(t.ts) >= Date.parse(f.from)) &&
  (!f.to || Date.parse(t.ts) <= Date.parse(f.to));
export class MemoryStore {
  constructor(dataset = createDataset()) {
    this.mode = "memory";
    this.dataset = dataset;
    this.exceptions = new Map();
    this.assessments = new Map();
    this.runs = [];
    this.pings = new Map();
    for (const p of telemetryRows(dataset, { evidenceOnly: true })) {
      if (!this.pings.has(p.vehicle_id)) this.pings.set(p.vehicle_id, []);
      this.pings.get(p.vehicle_id).push(p);
    }
  }
  async health() {
    return true;
  }
  async close() {}
  async references(type) {
    return this.dataset[type];
  }
  async transactions() {
    return this.dataset.transactions;
  }
  async telemetry(vehicleId, from, to) {
    return (this.pings.get(vehicleId) ?? []).filter(
      (p) => p.ts >= from && p.ts <= to,
    );
  }
  decorate(e) {
    const transaction = this.dataset.transactions.find(
      (t) => t.id === e.transaction_id,
    );
    return {
      ...e,
      transaction,
      vehicle: this.dataset.vehicles.find(
        (v) => v.id === transaction.vehicle_id,
      ),
      station: this.dataset.stations.find(
        (s) => s.id === transaction.station_id,
      ),
    };
  }
  async list(filters) {
    let rows = [...this.exceptions.values()]
      .map((e) => this.decorate(e))
      .filter(
        (e) =>
          (!filters.rule || e.rule === filters.rule) &&
          (!filters.status || e.status === filters.status) &&
          (!filters.severity || e.severity === filters.severity) &&
          (!filters.vehicle || e.vehicle.id === filters.vehicle) &&
          within(e.transaction, filters),
      );
    const rank = { critical: 0, high: 1, medium: 2 };
    rows.sort(
      (a, b) =>
        rank[a.severity] - rank[b.severity] ||
        b.transaction.ts.localeCompare(a.transaction.ts) ||
        a.id.localeCompare(b.id),
    );
    return {
      items: rows.slice(
        (filters.page - 1) * filters.limit,
        filters.page * filters.limit,
      ),
      total: rows.length,
      page: filters.page,
      limit: filters.limit,
    };
  }
  async summary() {
    const all = [...this.exceptions.values()],
      open = all.filter((e) => e.status === "open");
    const ids = new Set(open.map((e) => e.transaction_id));
    const tx = this.dataset.transactions.filter((t) => ids.has(t.id));
    return {
      open: open.length,
      total: all.length,
      flagged_transactions: ids.size,
      litres_at_risk: tx.reduce((s, t) => s + t.litres, 0),
      amount_at_risk: tx.reduce((s, t) => s + t.amount_inr, 0),
      by_rule: Object.fromEntries(
        [
          "location_mismatch",
          "over_capacity",
          "no_fuel_rise",
          "wrong_fuel",
        ].map((r) => [r, open.filter((e) => e.rule === r).length]),
      ),
      data_gaps: [...this.assessments.values()].filter(
        (a) => a.data_quality !== "complete",
      ).length,
      transactions: this.dataset.transactions.length,
    };
  }
  async detail(id) {
    const e = this.exceptions.get(id);
    if (!e) return null;
    return {
      ...this.decorate(e),
      related: [...this.exceptions.values()].filter(
        (x) => x.transaction_id === e.transaction_id,
      ),
      assessment: this.assessments.get(e.transaction_id),
    };
  }
  async update(id, status) {
    const e = this.exceptions.get(id);
    if (!e) return null;
    e.status = status;
    e.reviewed_at = new Date().toISOString();
    return this.detail(id);
  }
  async startRun(run) {
    this.runs.unshift(run);
  }
  async finishRun(run, results) {
    for (const { transaction, result } of results) {
      this.assessments.set(transaction.id, {
        transaction_id: transaction.id,
        data_quality: result.data_quality,
        missing: result.missing,
      });
      const active = new Set(
        result.flags.map((f) => `${transaction.id}-${f.rule}`),
      );
      for (const [id, e] of this.exceptions)
        if (e.transaction_id === transaction.id && !active.has(id))
          this.exceptions.delete(id);
      for (const f of result.flags) {
        const id = `${transaction.id}-${f.rule}`,
          old = this.exceptions.get(id);
        this.exceptions.set(id, {
          ...f,
          id,
          transaction_id: transaction.id,
          status: old?.status ?? "open",
          reviewed_at: old?.reviewed_at ?? null,
          detected_at: old?.detected_at ?? run.started_at,
          run_id: run.id,
        });
      }
    }
    Object.assign(
      this.runs.find((r) => r.id === run.id),
      run,
    );
  }
  async failRun(run) {
    Object.assign(
      this.runs.find((r) => r.id === run.id),
      run,
    );
  }
  async recentRuns() {
    return this.runs.slice(0, 20);
  }
  async withRunLock(fn) {
    if (this.running)
      throw Object.assign(new Error("Detection is already running"), {
        status: 409,
      });
    this.running = true;
    try {
      return await fn();
    } finally {
      this.running = false;
    }
  }
}
