import { randomUUID } from "node:crypto";
import { analyze } from "../rules/index.js";
export async function runDetection(store) {
  return store.withRunLock(async () => {
    const started = Date.now(),
      run = {
        id: randomUUID(),
        started_at: new Date(started).toISOString(),
        status: "running",
        txns_checked: 0,
        exceptions_raised: 0,
        data_gaps: 0,
      };
    await store.startRun({ ...run });
    try {
      const [tx, vehicles, stations] = await Promise.all([
        store.transactions(),
        store.references("vehicles"),
        store.references("stations"),
      ]);
      const vm = new Map(vehicles.map((v) => [v.id, v])),
        sm = new Map(stations.map((s) => [s.id, s]));
      const results = [];
      // Bound concurrency: each query reads only one vehicle's 40-minute evidence range.
      for (let i = 0; i < tx.length; i += 6) {
        const batch = await Promise.all(
          tx.slice(i, i + 6).map(async (transaction) => {
            const ts = Date.parse(transaction.ts);
            const pings = await store.telemetry(
              transaction.vehicle_id,
              new Date(ts - 10 * 60000).toISOString(),
              new Date(ts + 30 * 60000).toISOString(),
            );
            return {
              transaction,
              result: analyze(
                transaction,
                vm.get(transaction.vehicle_id),
                sm.get(transaction.station_id),
                pings,
              ),
            };
          }),
        );
        results.push(...batch);
      }
      Object.assign(run, {
        status: "completed",
        finished_at: new Date().toISOString(),
        txns_checked: tx.length,
        exceptions_raised: results.reduce(
          (n, r) => n + r.result.flags.length,
          0,
        ),
        data_gaps: results.filter((r) => r.result.data_quality !== "complete")
          .length,
        duration_ms: Date.now() - started,
      });
      await store.finishRun(run, results);
      return run;
    } catch (error) {
      await store.failRun({
        ...run,
        status: "failed",
        finished_at: new Date().toISOString(),
        error: "Detection failed; see server logs.",
      });
      throw error;
    }
  });
}
