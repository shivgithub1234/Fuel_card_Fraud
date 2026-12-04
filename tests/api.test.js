import test, { before } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { MemoryStore } from "../api/src/storage/memory.js";
import { runDetection } from "../api/src/detection/runner.js";
import { createApp } from "../api/src/app.js";
import { evaluate } from "../generator/evaluate.js";
import { createDataset } from "../generator/data.js";
let store, app;
before(async () => {
  store = new MemoryStore();
  await runDetection(store);
  app = createApp(store);
});
test("Seeded fraud is detected without false positives", async () => {
  const report = await evaluate(store);
  for (const r of Object.values(report)) {
    assert.ok(r.true_positive > 0);
    assert.equal(r.precision, 1);
    assert.equal(r.recall, 1);
  }
});
test("Seeded labels remain accurate across several random seeds", async () => {
  for (const seed of [1, 99, 2026]) {
    const other = new MemoryStore(createDataset({ seed }));
    await runDetection(other);
    for (const r of Object.values(await evaluate(other))) {
      assert.equal(r.false_positive, 0);
      assert.equal(r.false_negative, 0);
    }
  }
});
test("Health and references expose correct storage", async () => {
  const h = await request(app).get("/api/health").expect(200);
  assert.equal(h.body.storage, "memory");
  const v = await request(app).get("/api/vehicles").expect(200);
  assert.equal(v.body.length, 12);
});
test("Server filters and paginates exceptions", async () => {
  const r = await request(app)
    .get("/api/exceptions?rule=wrong_fuel&limit=1&page=1")
    .expect(200);
  assert.equal(r.body.items.length, 1);
  assert.equal(r.body.items[0].rule, "wrong_fuel");
  assert.equal(r.body.total, 2);
  const page2 = await request(app)
    .get("/api/exceptions?rule=wrong_fuel&limit=1&page=2")
    .expect(200);
  assert.notEqual(r.body.items[0].id, page2.body.items[0].id);
});
test("Date filters handle IST offsets", async () => {
  const r = await request(app)
    .get("/api/exceptions")
    .query({
      from: "2026-11-01T00:00:00+05:30",
      to: "2026-11-02T00:00:00+05:30",
    })
    .expect(200);
  assert.ok(
    r.body.items.every(
      (e) =>
        Date.parse(e.transaction.ts) < Date.parse("2026-11-02T00:00:00+05:30"),
    ),
  );
});
test("Summary does not double count purchases with multiple flags", async () => {
  const r = await request(app).get("/api/exceptions/summary").expect(200);
  const ids = new Set(
    [...store.exceptions.values()]
      .filter((e) => e.status === "open")
      .map((e) => e.transaction_id),
  );
  const amount = store.dataset.transactions
    .filter((t) => ids.has(t.id))
    .reduce((n, t) => n + t.amount_inr, 0);
  assert.equal(r.body.amount_at_risk, amount);
  assert.ok(r.body.open > r.body.flagged_transactions);
  assert.ok(r.body.data_gaps > 0);
});
test("Evidence endpoint includes cross-database context and bounded points", async () => {
  const id = [...store.exceptions.keys()][0];
  const d = await request(app).get(`/api/exceptions/${id}`).expect(200);
  assert.ok(
    d.body.station &&
      d.body.vehicle &&
      d.body.evidence &&
      d.body.related.length,
  );
  const t = await request(app)
    .get(`/api/exceptions/${id}/telemetry?window=60`)
    .expect(200);
  assert.ok(t.body.points.length > 0 && t.body.points.length <= 241);
});
test("Invalid filters, statuses, unknown IDs and windows return useful errors", async () => {
  for (const url of [
    "/api/exceptions?page=0",
    "/api/exceptions?rule=invalid",
    "/api/exceptions?vehicle=abc",
    "/api/exceptions?from=garbage",
    "/api/exceptions?from=2026-12-02T00:00:00Z&to=2026-12-01T00:00:00Z",
    "/api/exceptions/x/telemetry?window=999",
  ])
    await request(app).get(url).expect(400);
  await request(app)
    .patch("/api/exceptions/unknown")
    .send({ status: "invalid" })
    .expect(400);
  await request(app).get("/api/exceptions/unknown").expect(404);
  await request(app)
    .patch("/api/exceptions/unknown")
    .send({ status: "open" })
    .expect(404);
});
test("Reviews persist after idempotent reruns and summary updates", async () => {
  const id = [...store.exceptions.keys()][0];
  const count = store.exceptions.size;
  await request(app)
    .patch(`/api/exceptions/${id}`)
    .send({ status: "confirmed" })
    .expect(200);
  await request(app).post("/api/detection/run").expect(200);
  assert.equal(store.exceptions.size, count);
  assert.equal(store.exceptions.get(id).status, "confirmed");
  const runs = await request(app).get("/api/detection/runs").expect(200);
  assert.equal(runs.body[0].status, "completed");
  await request(app)
    .patch(`/api/exceptions/${id}`)
    .send({ status: "open" })
    .expect(200);
});
test("Only one detection may run at a time", async () => {
  await store.withRunLock(async () => {
    await request(app).post("/api/detection/run").expect(409);
  });
});
test("Optional write key protects mutations but permits reads", async () => {
  const locked = createApp(store, { writeKey: "test-key" });
  await request(locked).post("/api/detection/run").expect(401);
  await request(locked).get("/api/exceptions").expect(200);
  await request(locked)
    .post("/api/detection/run")
    .set("X-API-Key", "test-key")
    .expect(200);
});
