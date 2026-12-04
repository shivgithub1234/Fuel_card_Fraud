import test from "node:test";
import assert from "node:assert/strict";
import { analyze, haversine, median } from "../api/src/rules/index.js";
const vehicle = { id: 1, fuel_type: "petrol", tank_capacity_l: 60 },
  station = { lat: 12.97, lon: 77.59 };
const txn = {
  id: 1,
  vehicle_id: 1,
  ts: "2026-11-01T08:00:00.000Z",
  litres: 30,
  fuel_type: "petrol",
};
function pings({ rise = 30, offset = 0 } = {}) {
  return Array.from({ length: 81 }, (_, i) => {
    const min = i / 2 - 10;
    return {
      vehicle_id: 1,
      ts: new Date(Date.parse(txn.ts) + min * 60000).toISOString(),
      lat: station.lat + offset,
      lon: station.lon,
      fuel_level_l: 10 + (min >= 0 ? rise : 0) + ((i % 3) - 1) * 0.4,
    };
  });
}
const rules = (t = txn, p = pings(), v = vehicle) =>
  analyze(t, v, station, p).flags.map((f) => f.rule);
test("Haversine handles identical, known and antipodal coordinates", () => {
  assert.equal(haversine(station, station), 0);
  assert.ok(
    Math.abs(haversine({ lat: 0, lon: 0 }, { lat: 0, lon: 1 }) - 111195) < 2,
  );
  assert.ok(
    Number.isFinite(haversine({ lat: 0, lon: 0 }, { lat: 0, lon: 180 })),
  );
});
test("Median resists outliers and does not mutate readings", () => {
  const a = [200, 10, 11, 12, 9];
  assert.equal(median(a), 11);
  assert.equal(a[0], 200);
  assert.equal(median([10, 12]), 11);
  assert.equal(median([]), null);
});
test("Normal fill and sensor wobble produce no flags", () =>
  assert.deepEqual(rules(), []));
test("Remote vehicle is flagged and distance is retained", () => {
  const r = analyze(txn, vehicle, station, pings({ offset: 0.12 }));
  assert.equal(r.flags[0].rule, "location_mismatch");
  assert.ok(r.evidence.distance_m > 13000);
  assert.equal(r.flags[0].severity, "high");
});
test("Only litres strictly above tank capacity are flagged", () => {
  assert.ok(rules({ ...txn, litres: 61 }).includes("over_capacity"));
  assert.ok(!rules({ ...txn, litres: 60 }).includes("over_capacity"));
});
test("No-rise requires both less than half the purchase and less than 5 litres", () => {
  assert.deepEqual(rules(txn, pings({ rise: 0 })), ["no_fuel_rise"]);
  assert.ok(!rules(txn, pings({ rise: 6 })).includes("no_fuel_rise"));
  assert.ok(
    !rules({ ...txn, litres: 4 }, pings({ rise: 3 })).includes("no_fuel_rise"),
  );
});
test("Wrong fuel uses registered vehicle type", () =>
  assert.deepEqual(rules({ ...txn, fuel_type: "diesel" }), ["wrong_fuel"]));
test("Multiple independent flags escalate to critical", () => {
  const r = analyze(
    { ...txn, fuel_type: "diesel", litres: 90 },
    vehicle,
    station,
    pings({ rise: 0 }),
  );
  assert.equal(r.flags.length, 3);
  assert.ok(r.flags.every((f) => f.severity === "critical"));
});
test("Missing telemetry is not fraud; metadata rules still run", () => {
  const r = analyze(txn, vehicle, station, []);
  assert.equal(r.data_quality, "insufficient_telemetry");
  assert.equal(r.flags.length, 0);
  assert.equal(r.missing.length, 3);
  assert.deepEqual(rules({ ...txn, fuel_type: "diesel" }, []), ["wrong_fuel"]);
});
test("Fuel requires at least three samples in each window", () => {
  const r = analyze(txn, vehicle, station, [
    ...pings({ rise: 0 }).filter((p) => p.ts < txn.ts),
    ...pings({ rise: 0 })
      .filter((p) => p.ts > txn.ts)
      .slice(-2),
  ]);
  assert.equal(r.evidence.after_l, null);
  assert.ok(!r.flags.some((f) => f.rule === "no_fuel_rise"));
});
test("Closest timestamp wins; equidistant samples prefer the earlier ping", () => {
  const p = [
    {
      vehicle_id: 1,
      ts: "2026-11-01T08:01:00Z",
      lat: 15,
      lon: 77,
      fuel_level_l: 20,
    },
    { vehicle_id: 1, ts: "2026-11-01T07:59:00Z", ...station, fuel_level_l: 10 },
  ];
  const r = analyze(txn, vehicle, station, p);
  assert.equal(r.evidence.distance_m, 0);
});
test("Pings outside GPS tolerance or belonging to another vehicle are ignored", () => {
  const r = analyze(txn, vehicle, station, [
    { ...pings()[0], lat: 15 },
    { ...pings()[20], vehicle_id: 2, lat: 15 },
  ]);
  assert.equal(r.evidence.nearest, null);
  assert.ok(!r.flags.some((f) => f.rule === "location_mismatch"));
});
