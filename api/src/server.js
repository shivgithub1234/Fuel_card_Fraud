import "./env.js";
import { createApp } from "./app.js";
import { MemoryStore } from "./storage/memory.js";
import { DatabaseStore } from "./storage/database.js";
import { runDetection } from "./detection/runner.js";
const store =
  process.env.STORAGE === "memory" ? new MemoryStore() : new DatabaseStore();
await store.health();
if (store.mode === "memory") await runDetection(store);
const port = Number(process.env.PORT ?? 3001);
const server = createApp(store).listen(port, () =>
  console.log(
    `FuelGuard running at http://localhost:${port} (${store.mode}, simulated data)`,
  ),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () =>
    server.close(async () => {
      await store.close();
      process.exit(0);
    }),
  );
