// All detection thresholds live here. Time windows are relative to the purchase.
export const rulesConfig = Object.freeze({
  locationThresholdM: 1000,
  highDistanceM: 5000,
  nearestPingMinutes: 5,
  beforeMinutes: 10,
  afterStartMinutes: 10,
  afterEndMinutes: 30,
  minimumFuelSamples: 3,
  minimumRiseFraction: 0.5,
  maximumLowRiseL: 5,
});
export const RULES = {
  location_mismatch: "Location mismatch",
  over_capacity: "Over capacity",
  no_fuel_rise: "No fuel rise",
  wrong_fuel: "Wrong fuel",
};
