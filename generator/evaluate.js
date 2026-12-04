import "../api/src/env.js";
import { MemoryStore } from "../api/src/storage/memory.js";
import { runDetection } from "../api/src/detection/runner.js";
import { RULES } from "../api/src/config.js";
export async function evaluate(store) {
  const transactions = await store.transactions();
  const report = {};
  for (const rule of Object.keys(RULES)) {
    let tp = 0,
      fp = 0,
      fn = 0;
    let page = 1,
      actual = new Set();
    while (true) {
      const result = await store.list({ rule, page, limit: 100 });
      result.items.forEach((e) => actual.add(e.transaction_id));
      if (page * 100 >= result.total) break;
      page++;
    }
    for (const t of transactions) {
      const truth = t.ground_truth.includes(rule),
        predicted = actual.has(t.id);
      if (truth && predicted) tp++;
      if (!truth && predicted) fp++;
      if (truth && !predicted) fn++;
    }
    report[rule] = {
      true_positive: tp,
      false_positive: fp,
      false_negative: fn,
      precision: tp + fp ? tp / (tp + fp) : null,
      recall: tp + fn ? tp / (tp + fn) : null,
    };
  }
  return report;
}
if (
  process.argv[1] &&
  import.meta.url ===
    (await import("node:url")).pathToFileURL(process.argv[1]).href
) {
  const store = process.argv.includes("--database")
    ? new (await import("../api/src/storage/database.js")).DatabaseStore()
    : new MemoryStore();
  try {
    await runDetection(store);
    console.table(await evaluate(store));
  } finally {
    await store.close();
  }
}
