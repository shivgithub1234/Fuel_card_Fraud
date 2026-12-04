import { rulesConfig as defaults } from "../config.js";
export function haversine(a, b) {
  const rad = (x) => (x * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) *
      Math.cos(rad(b.lat)) *
      Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}
export function median(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b),
    m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
export function analyze(
  transaction,
  vehicle,
  station,
  telemetry,
  config = defaults,
) {
  const t = Date.parse(transaction.ts),
    minute = 60000;
  const valid = telemetry.filter(
    (p) => p.vehicle_id === vehicle.id && Number.isFinite(Date.parse(p.ts)),
  );
  const gps = valid.filter(
    (p) =>
      Math.abs(Date.parse(p.ts) - t) <= config.nearestPingMinutes * minute &&
      Number.isFinite(p.lat) &&
      Number.isFinite(p.lon),
  );
  // Stable tie-break: prefer the earlier ping if two readings are equally close.
  gps.sort(
    (a, b) =>
      Math.abs(Date.parse(a.ts) - t) - Math.abs(Date.parse(b.ts) - t) ||
      Date.parse(a.ts) - Date.parse(b.ts),
  );
  const nearest = gps[0] ?? null;
  const before = valid.filter(
    (p) =>
      Date.parse(p.ts) >= t - config.beforeMinutes * minute &&
      Date.parse(p.ts) < t &&
      Number.isFinite(p.fuel_level_l),
  );
  const after = valid.filter(
    (p) =>
      Date.parse(p.ts) >= t + config.afterStartMinutes * minute &&
      Date.parse(p.ts) <= t + config.afterEndMinutes * minute &&
      Number.isFinite(p.fuel_level_l),
  );
  const beforeL =
    before.length >= config.minimumFuelSamples
      ? median(before.map((p) => p.fuel_level_l))
      : null;
  const afterL =
    after.length >= config.minimumFuelSamples
      ? median(after.map((p) => p.fuel_level_l))
      : null;
  const rise = beforeL !== null && afterL !== null ? afterL - beforeL : null;
  const distanceM = nearest ? haversine(nearest, station) : null;
  const evidence = {
    nearest,
    distance_m: distanceM,
    before_l: beforeL,
    after_l: afterL,
    rise_l: rise,
    before_samples: before.length,
    after_samples: after.length,
    litres: transaction.litres,
    tank_capacity_l: vehicle.tank_capacity_l,
    purchased_fuel: transaction.fuel_type,
    vehicle_fuel: vehicle.fuel_type,
    station: { lat: station.lat, lon: station.lon },
    thresholds: config,
  };
  const flags = [];
  const add = (rule, severity, explanation) =>
    flags.push({ rule, severity, explanation, evidence });
  if (distanceM > config.locationThresholdM)
    add(
      "location_mismatch",
      distanceM > config.highDistanceM ? "high" : "medium",
      `Vehicle was ${(distanceM / 1000).toFixed(2)} km from the station at the closest GPS reading.`,
    );
  if (transaction.litres > vehicle.tank_capacity_l)
    add(
      "over_capacity",
      "high",
      `${transaction.litres} L purchased for a ${vehicle.tank_capacity_l} L tank.`,
    );
  if (
    rise !== null &&
    rise < transaction.litres * config.minimumRiseFraction &&
    rise < config.maximumLowRiseL
  )
    add(
      "no_fuel_rise",
      "medium",
      `Median fuel level changed by ${rise.toFixed(1)} L after a ${transaction.litres} L purchase.`,
    );
  if (transaction.fuel_type !== vehicle.fuel_type)
    add(
      "wrong_fuel",
      "high",
      `${transaction.fuel_type} purchased for a ${vehicle.fuel_type} vehicle.`,
    );
  if (flags.length >= 2) flags.forEach((f) => (f.severity = "critical"));
  const missing = [];
  if (!nearest) missing.push("GPS within 5 minutes");
  if (beforeL === null) missing.push("fuel readings before purchase");
  if (afterL === null) missing.push("fuel readings after purchase");
  return {
    flags,
    evidence,
    data_quality: missing.length ? "insufficient_telemetry" : "complete",
    missing,
  };
}
