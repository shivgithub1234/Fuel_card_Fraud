import express from "express";
import { z } from "zod";
import { timingSafeEqual } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RULES, rulesConfig } from "./config.js";
import { runDetection } from "./detection/runner.js";
const querySchema = z
  .object({
    rule: z.enum(Object.keys(RULES)).optional(),
    vehicle: z.coerce.number().int().positive().optional(),
    status: z.enum(["open", "confirmed", "dismissed"]).optional(),
    severity: z.enum(["critical", "high", "medium"]).optional(),
    from: z.iso.datetime({ offset: true }).optional(),
    to: z.iso.datetime({ offset: true }).optional(),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(12),
  })
  .refine((f) => !f.from || !f.to || Date.parse(f.from) <= Date.parse(f.to), {
    message: "From date must be before to date",
  });
export function createApp(
  store,
  { writeKey = process.env.API_WRITE_KEY } = {},
) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "16kb" }));
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (writeKey && ["POST", "PATCH", "DELETE"].includes(req.method)) {
      const supplied = Buffer.from(req.get("X-API-Key") ?? ""),
        expected = Buffer.from(writeKey);
      if (
        supplied.length !== expected.length ||
        !timingSafeEqual(supplied, expected)
      )
        return res
          .status(401)
          .json({ error: "A valid write API key is required." });
    }
    next();
  });
  app.get("/api/health", async (req, res) => {
    await store.health();
    res.json({ status: "ok", storage: store.mode, simulated: true });
  });
  app.get("/api/config", (req, res) =>
    res.json({
      rules: RULES,
      thresholds: rulesConfig,
      storage: store.mode,
      write_key_required: Boolean(writeKey),
    }),
  );
  app.get("/api/exceptions/summary", async (req, res) =>
    res.json(await store.summary()),
  );
  app.get("/api/exceptions", async (req, res) =>
    res.json(await store.list(querySchema.parse(req.query))),
  );
  app.get("/api/exceptions/:id/telemetry", async (req, res) => {
    const { window } = z
      .object({ window: z.coerce.number().int().min(10).max(60).default(30) })
      .parse(req.query);
    const e = await store.detail(req.params.id);
    if (!e) return res.status(404).json({ error: "Exception not found" });
    const t = Date.parse(e.transaction.ts),
      from = new Date(t - window * 60000).toISOString(),
      to = new Date(t + window * 60000).toISOString();
    const points = await (store.chartTelemetry ?? store.telemetry).call(
      store,
      e.transaction.vehicle_id,
      from,
      to,
    );
    const stride = Math.max(1, Math.ceil(points.length / 241));
    res.json({
      points: points.filter((_, i) => i % stride === 0),
      from,
      to,
      purchase_time: e.transaction.ts,
    });
  });
  app.get("/api/exceptions/:id", async (req, res) => {
    const e = await store.detail(req.params.id);
    if (!e) return res.status(404).json({ error: "Exception not found" });
    res.json(e);
  });
  app.patch("/api/exceptions/:id", async (req, res) => {
    const { status } = z
      .object({ status: z.enum(["open", "confirmed", "dismissed"]) })
      .strict()
      .parse(req.body);
    const e = await store.update(req.params.id, status);
    if (!e) return res.status(404).json({ error: "Exception not found" });
    res.json(e);
  });
  for (const type of ["vehicles", "stations"])
    app.get(`/api/${type}`, async (req, res) =>
      res.json(await store.references(type)),
    );
  app.get("/api/detection/runs", async (req, res) =>
    res.json(await store.recentRuns()),
  );
  app.post("/api/detection/run", async (req, res) =>
    res.json(await runDetection(store)),
  );
  app.use("/api", (req, res) =>
    res.status(404).json({ error: "API endpoint not found" }),
  );
  const dist = fileURLToPath(new URL("../../dist/", import.meta.url));
  // Resolve from repository root (api/src -> ../../).
  app.use(express.static(dist));
  app.get("/{*splat}", (req, res, next) =>
    res.sendFile(path.join(dist, "index.html"), (err) =>
      err ? next(err) : undefined,
    ),
  );
  app.use((err, req, res, next) => {
    if (err instanceof z.ZodError)
      return res
        .status(400)
        .json({
          error: "Invalid request",
          details: err.issues.map((i) => i.message),
        });
    const status = err.status ?? 500;
    if (status >= 500) console.error(err);
    res
      .status(status)
      .json({
        error:
          status >= 500
            ? "The server could not complete the request. Check server logs."
            : err.message,
      });
  });
  return app;
}
