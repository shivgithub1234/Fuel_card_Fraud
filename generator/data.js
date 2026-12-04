const DAY = 86400000;
export function random(seed) {
  let n = seed >>> 0;
  return () => {
    n += 0x6d2b79f5;
    let t = n;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function createDataset({
  vehicles: count = 12,
  days = 7,
  seed = 42,
  start = "2026-11-01T00:00:00Z",
} = {}) {
  const rng = random(seed),
    base = Date.parse(start);
  const vehicles = Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    plate: `KA-${String(1 + (i % 5)).padStart(2, "0")}-MQ-${1000 + i}`,
    make_model: ["Tata Ace", "Mahindra Bolero", "Maruti Eeco"][i % 3],
    fuel_type: i % 3 === 2 ? "petrol" : "diesel",
    tank_capacity_l: [60, 60, 40][i % 3],
  }));
  const stations = Array.from({ length: 40 }, (_, i) => ({
    id: i + 1,
    name: `${["Indiranagar", "Whitefield", "Koramangala", "Hebbal", "Electronic City", "Yelahanka", "JP Nagar", "Marathahalli"][i % 8]} ${Math.floor(i / 8) + 1}`,
    brand: ["IndianOil", "HP", "Bharat Petroleum"][i % 3],
    lat: 12.9 + (i % 8) * 0.018,
    lon: 77.53 + Math.floor(i / 8) * 0.028,
    fuel_types_sold: ["petrol", "diesel"],
  }));
  const cards = vehicles.map((v) => ({
    id: v.id,
    vehicle_id: v.id,
    card_number_masked: `•••• ${4100 + v.id}`,
    driver_name: `Demo driver ${String(v.id).padStart(2, "0")}`,
    status: "active",
  }));
  const transactions = [];
  for (let day = 0; day < days; day++)
    for (const v of vehicles)
      for (const hour of [8, 20]) {
        const id = transactions.length + 1,
          station = stations[Math.floor(rng() * stations.length)];
        const kind =
          id % 20 === 0
            ? [
                "location_mismatch",
                "over_capacity",
                "no_fuel_rise",
                "wrong_fuel",
              ][Math.floor(id / 20 - 1) % 4]
            : null;
        const litres =
          kind === "over_capacity"
            ? v.tank_capacity_l + 25
            : Math.min(v.tank_capacity_l - 15, 22 + Math.floor(rng() * 10));
        const fuel =
          kind === "wrong_fuel"
            ? v.fuel_type === "diesel"
              ? "petrol"
              : "diesel"
            : v.fuel_type;
        transactions.push({
          id,
          card_id: v.id,
          vehicle_id: v.id,
          station_id: station.id,
          ts: new Date(
            base + day * DAY + hour * 3600000 + v.id * 60000,
          ).toISOString(),
          litres,
          fuel_type: fuel,
          amount_inr:
            Math.round(litres * (fuel === "diesel" ? 92 : 103) * 100) / 100,
          ground_truth:
            kind === "location_mismatch"
              ? [kind, "no_fuel_rise"]
              : kind
                ? [kind]
                : [],
          telemetry_gap: id % 53 === 0 && !kind,
        });
      }
  return { vehicles, stations, cards, transactions, seed, start: base, days };
}
export function* telemetryRows(
  dataset,
  { stepSeconds = 30, evidenceOnly = false } = {},
) {
  const rng = random(dataset.seed + 1),
    step = stepSeconds * 1000;
  for (const v of dataset.vehicles) {
    const events = dataset.transactions
      .filter((t) => t.vehicle_id === v.id)
      .sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
    let nextIndex = 0;
    for (
      let ts = dataset.start;
      ts < dataset.start + dataset.days * DAY;
      ts += step
    ) {
      while (
        nextIndex < events.length &&
        Date.parse(events[nextIndex].ts) <= ts
      )
        nextIndex++;
      const prev = events[nextIndex - 1],
        next = events[nextIndex];
      const near = !prev
        ? next
        : !next
          ? prev
          : ts - Date.parse(prev.ts) < Date.parse(next.ts) - ts
            ? prev
            : next;
      const dt = ts - Date.parse(near.ts);
      if (evidenceOnly && Math.abs(dt) > 30 * 60000) continue;
      if (near.telemetry_gap && Math.abs(dt) <= 31 * 60000) continue;
      const station = dataset.stations.find((s) => s.id === near.station_id);
      const remote = near.ground_truth.includes("location_mismatch");
      const off =
        Math.abs(dt) <= 30 * 60000
          ? 0
          : Math.sin((Math.abs(dt) - 30 * 60000) / 3600000) * 0.012;
      const actualFill = (t) =>
        !t || t.ground_truth.includes("no_fuel_rise")
          ? 0
          : Math.min(t.litres, v.tank_capacity_l - 12);
      const prevTime = prev ? Date.parse(prev.ts) : dataset.start - 4 * 3600000;
      const nextTime = next
        ? Date.parse(next.ts)
        : dataset.start + (dataset.days + 0.4) * DAY;
      const remaining =
        1 - Math.min(1, Math.max(0, (ts - prevTime) / (nextTime - prevTime)));
      const fuel = 12 + (prev ? actualFill(prev) : 20) * remaining;
      yield {
        vehicle_id: v.id,
        ts: new Date(ts).toISOString(),
        lat: station.lat + (remote ? 0.12 : 0) + off + (rng() - 0.5) * 0.00007,
        lon: station.lon + (remote ? 0.08 : 0) + off + (rng() - 0.5) * 0.00007,
        speed_kmh: Math.abs(dt) < 30 * 60000 ? 0 : 35,
        fuel_level_l: Math.max(
          0,
          Math.min(v.tank_capacity_l, fuel + (rng() - 0.5) * 0.6),
        ),
        ignition: Math.abs(dt) < 30 * 60000 ? 0 : 1,
      };
    }
  }
}
