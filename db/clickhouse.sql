CREATE TABLE IF NOT EXISTS telemetry (
 vehicle_id UInt32, ts DateTime64(3, 'UTC'), lat Float64, lon Float64,
 speed_kmh Float32, fuel_level_l Float32, ignition UInt8
) ENGINE = MergeTree
PARTITION BY toYYYYMM(ts)
ORDER BY (vehicle_id, ts);
