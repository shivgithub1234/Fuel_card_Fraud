import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { DatabaseStore } from "../../api/src/storage/database.js";
import { seedDatabase } from "../../generator/seed.js";
import { runDetection } from "../../api/src/detection/runner.js";
import { createApp } from "../../api/src/app.js";
import { evaluate } from "../../generator/evaluate.js";
test("Real PostgreSQL + ClickHouse: seed, detect, evidence, filters, review and rerun", async () => {
  const store = new DatabaseStore();
  try {
    await store.health();
    await seedDatabase(store);
    const run = await runDetection(store);
    assert.equal(run.status, "completed");
    assert.equal(run.txns_checked, 168);
    for (const r of Object.values(await evaluate(store))) {
      assert.equal(r.precision, 1);
      assert.equal(r.recall, 1);
    }
    const app = createApp(store);
    const list = await request(app)
      .get("/api/exceptions?rule=location_mismatch&limit=1")
      .expect(200);
    const e = list.body.items[0];
    assert.ok(e.evidence.distance_m > 1000);
    assert.equal(list.body.total, 2);
    const detail = await request(app)
      .get(`/api/exceptions/${e.id}`)
      .expect(200);
    assert.equal(detail.body.related.length, 2);
    const pings = await request(app)
      .get(`/api/exceptions/${e.id}/telemetry`)
      .expect(200);
    assert.ok(pings.body.points.length > 0);
    assert.ok(Number.isFinite(Date.parse(pings.body.points[0].ts)));
    const summary = await request(app)
      .get("/api/exceptions/summary")
      .expect(200);
    assert.equal(summary.body.flagged_transactions, 8);
    assert.equal(summary.body.open, 10);
    await request(app)
      .patch(`/api/exceptions/${e.id}`)
      .send({ status: "dismissed" })
      .expect(200);
    await runDetection(store);
    assert.equal((await store.detail(e.id)).status, "dismissed");
    const filtered = await request(app)
      .get("/api/exceptions")
      .query({
        status: "dismissed",
        vehicle: e.vehicle.id,
        from: "2026-11-01T00:00:00+05:30",
        to: "2026-11-08T00:00:00+05:30",
      })
      .expect(200);
    assert.equal(filtered.body.total, 1);
    await store.withRunLock(async () => {
      await assert.rejects(() => runDetection(store), /already running/);
    });
    await store.update(e.id, "open");
  } finally {
    await store.close();
  }
});
