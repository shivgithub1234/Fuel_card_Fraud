import "../api/src/env.js";
import { readFile } from "node:fs/promises";
import { DatabaseStore } from "../api/src/storage/database.js";
import { createDataset, telemetryRows } from "./data.js";
import { runDetection } from "../api/src/detection/runner.js";
export async function seedDatabase(store, options = {}) {
  await store.pg.query(
    await readFile(new URL("../db/postgres.sql", import.meta.url), "utf8"),
  );
  await store.ch.command({
    query: await readFile(
      new URL("../db/clickhouse.sql", import.meta.url),
      "utf8",
    ),
  });
  const existing = await store.pg.query(
    "SELECT count(*)::int AS n FROM transactions",
  );
  if (existing.rows[0].n > 0) {
    console.log("Dataset already exists; seed skipped.");
    return { skipped: true };
  }
  const d = createDataset(options);
  // Seeding is intended for an empty local demo database. Never erase existing data.
  const c = await store.pg.connect();
  try {
    await c.query("BEGIN");
    for (const v of d.vehicles)
      await c.query("INSERT INTO vehicles VALUES($1,$2,$3,$4,$5)", [
        v.id,
        v.plate,
        v.make_model,
        v.fuel_type,
        v.tank_capacity_l,
      ]);
    for (const s of d.stations)
      await c.query("INSERT INTO stations VALUES($1,$2,$3,$4,$5,$6)", [
        s.id,
        s.name,
        s.brand,
        s.lat,
        s.lon,
        s.fuel_types_sold,
      ]);
    for (const f of d.cards)
      await c.query("INSERT INTO fuel_cards VALUES($1,$2,$3,$4,$5)", [
        f.id,
        f.card_number_masked,
        f.vehicle_id,
        f.driver_name,
        f.status,
      ]);
    for (const t of d.transactions)
      await c.query(
        "INSERT INTO transactions VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
        [
          t.id,
          t.card_id,
          t.vehicle_id,
          t.station_id,
          t.ts,
          t.litres,
          t.fuel_type,
          t.amount_inr,
          t.ground_truth,
        ],
      );
    let batch = [],
      count = 0;
    // Clear only orphaned telemetry when the relational dataset is empty (e.g. an interrupted seed).
    await store.ch.command({ query: "TRUNCATE TABLE telemetry" });
    for (const p of telemetryRows(d)) {
      batch.push({ ...p, ts: p.ts.replace("T", " ").replace("Z", "") });
      if (batch.length === 10000) {
        await store.ch.insert({
          table: "telemetry",
          values: batch,
          format: "JSONEachRow",
        });
        count += batch.length;
        batch = [];
      }
    }
    if (batch.length) {
      await store.ch.insert({
        table: "telemetry",
        values: batch,
        format: "JSONEachRow",
      });
      count += batch.length;
    }
    await c.query("COMMIT");
    console.log(
      JSON.stringify({
        vehicles: d.vehicles.length,
        transactions: d.transactions.length,
        telemetry: count,
      }),
    );
    return { transactions: d.transactions.length, telemetry: count };
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
if (
  process.argv[1] &&
  import.meta.url ===
    (await import("node:url")).pathToFileURL(process.argv[1]).href
) {
  const store = new DatabaseStore();
  try {
    await seedDatabase(
      store,
      process.argv.includes("--full") ? { vehicles: 50, days: 30 } : {},
    );
    console.log(await runDetection(store));
  } finally {
    await store.close();
  }
}
