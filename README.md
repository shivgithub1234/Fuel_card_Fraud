# FuelGuard — Fuel Card Fraud Detector

An evidence-first fleet dashboard that checks whether fuel-card purchases match the assigned vehicle's GPS and fuel-level readings. Built with **React, Node.js, Express, PostgreSQL and ClickHouse** as an independent portfolio project inspired by connected-vehicle analytics. Not affiliated with Motorq.

Every exception includes a map, fuel chart, measured values and a plain-language explanation. A flag is a reason to investigate, **not proof of fraud**.

![FuelGuard exceptions dashboard](docs/dashboard.png)

![Purchase evidence with GPS distance and fuel-level chart](docs/evidence.png)

## Run it

### Full stack — Docker Compose

Requires Docker Desktop / Docker Engine with Compose v2.

```sh
git clone https://github.com/shivgithub1234/Fuel_card_Fraud.git
cd Fuel_card_Fraud
docker compose up --build
```

Open **http://localhost:3001**. Compose starts PostgreSQL and ClickHouse, waits for health checks, creates the schemas, seeds the two sources, runs detection, then starts the app. The built React app is served by Express, so there is one application port. Database volumes and review decisions survive restarts. Seeding skips an existing relational dataset; it does not overwrite it.

### Quick demo — no Docker

Requires Node.js 22+ and npm.

```sh
npm ci
npm run demo
```

Open **http://localhost:3001**. This mode uses the same generator, rules, API and dashboard with an in-memory storage adapter. It automatically seeds and detects on startup. **Demo review decisions reset when the process restarts.**

For development with hot reload:

```sh
npm run dev:demo
```

Open the Vite URL printed in the terminal (normally **http://localhost:5173**). For database development, start `docker compose up -d postgres clickhouse`, copy `.env.example` to `.env`, run `npm run seed`, then `npm run dev`.

## What you can do

- Review exceptions with filters for rule, vehicle, severity, status and purchase dates; results are paginated on the server.
- Inspect a station pin and 1 km radius, a vehicle track, the nearest GPS ping and its distance to the station.
- Compare measured fuel with a tank-capped expected level, with the purchase time marked on the chart.
- Confirm, dismiss or reopen individual flags. Related flags retain separate review decisions.
- Run detection again without creating duplicates or losing review decisions for retained flags.
- Inspect recent detection runs, durations, transaction counts and telemetry gaps.
- See open exposure totals that count each transaction only once, even if it triggers several rules.

All displayed dates use **Asia/Kolkata (IST)**. Dates are stored and queried in UTC. Date filters convert IST day boundaries to explicit UTC offsets.

## Architecture

```mermaid
flowchart LR
  G[Seeded Node.js generator] --> P[(PostgreSQL)]
  G --> C[(ClickHouse)]
  P --> D[Detection runner]
  C --> D
  D --> P
  P --> A[Express API]
  C --> A
  A --> R[React dashboard]
```

**PostgreSQL** holds vehicles, stations, assigned fuel cards, transactions, per-rule exceptions, data-quality assessments and run logs. Foreign keys protect the relationships; a unique `(transaction_id, rule)` pair makes reruns idempotent. Reviews are updated independently of the measured evidence.

**ClickHouse** holds append-only telemetry in a `MergeTree`, partitioned by month and ordered by `(vehicle_id, ts)`. Detection issues parameterised range queries for one vehicle from 10 minutes before to 30 minutes after each purchase, with a maximum of six queries in flight. The service joins those readings to PostgreSQL metadata and evaluates the rules. Chart queries aggregate into 30-second buckets; the API returns at most 241 points.

The current runner is a **bounded, synchronous batch job**, not a streaming worker or an ASOF JOIN implementation. A PostgreSQL advisory lock prevents simultaneous detection passes across server processes. Detection evidence and completed-run counts are committed together in a PostgreSQL transaction. Failed passes are recorded separately.

## Rules and evidence

Thresholds live in [`api/src/config.js`](api/src/config.js).

| Rule              | Condition                                                                                                 | Missing-data handling                                        |
| ----------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Location mismatch | Closest GPS reading within ±5 minutes is **more than 1,000 m** from the station, using Haversine distance | Skip GPS rule if there is no reading in the tolerance window |
| Over capacity     | Purchased litres **exceed the entire tank capacity**                                                      | Works without telemetry                                      |
| No fuel rise      | Median rise is **less than 50% of purchased litres AND less than 5 L**                                    | Require at least 3 valid readings in each fuel window        |
| Wrong fuel        | Purchased fuel differs from the vehicle's registered fuel type                                            | Works without telemetry                                      |

Fuel windows are **[−10 min, 0)** and **[+10 min, +30 min]**. Medians reduce the impact of sensor wobble. Equal-distance GPS timestamps prefer the earlier ping. No interpolation is used. Fuel rules intentionally wait for the after-purchase window; the current simulated dataset is historical.

The brief's rule table and later prose differed on the 5 L condition; this implementation uses the stricter **two-condition** table definition. A rise of 6 L on a 30 L purchase therefore does not trigger this rule. The softer “remaining tank space” variant is not enabled.

Wrong fuel and over-capacity flags are high severity; location mismatch is high above 5 km and medium otherwise; no-rise flags are medium. Two or more flags on a purchase elevate all of them to critical. Severity expresses review priority, not certainty.

Evidence JSON stores the readings, before/after medians, sample counts, purchased volume, tank capacity, fuel types and thresholds used. Missing readings produce a separate `insufficient_telemetry` assessment rather than a fabricated fraud flag.

## Reproducible simulated data

The default dataset uses seed **42**, 12 vehicles, 12 assigned cards, 40 stations around Bengaluru and 7 days starting 1 November 2026. There are **168 purchases**, roughly **241,000 telemetry readings** at 30-second intervals, and 8 deliberately suspicious transactions (10 rule-level flags). Three clean purchases have deliberately missing evidence windows.

Planted cases cover remote card usage, over-capacity purchases, no fuel rise and wrong fuel. Remote card usage also correctly carries a no-rise ground-truth label. The generator adds small GPS jitter and fuel sensor noise. Routes and consumption are deliberately simplified; these are test fixtures, not a realistic fleet behaviour model.

For an empty database, a larger preset generates 50 vehicles, 30 days, **3,000 transactions** and approximately **4.3 million pings**:

```sh
docker compose up -d --wait postgres clickhouse
docker compose run --rm seed node generator/seed.js --full
docker compose up app
```

The generator streams telemetry to ClickHouse in 10,000-row batches. The in-memory demo retains evidence windows only. To use a fresh independent Docker dataset without deleting an existing one, pass a different Compose project name, for example `docker compose -p fuelguard_large ...`, after stopping any containers using the same host ports.

Ground-truth labels are used only by the generator and evaluator. **The detection engine never reads them.**

## Tests and evaluation

```sh
npm test                       # rules, API, status persistence, locks, metrics
npm run evaluate               # deterministic labelled evaluation, memory mode
npm run build                  # production React build
npx playwright install chromium
npm run test:browser            # desktop/mobile, map/chart, filters, review, rerun

# With the two databases running:
npm run test:integration
npm run evaluate -- --database
```

Default seeded results:

| Rule              | True positives | False positives | False negatives | Precision | Recall |
| ----------------- | -------------: | --------------: | --------------: | --------: | -----: |
| Location mismatch |              2 |               0 |               0 |      100% |   100% |
| Over capacity     |              2 |               0 |               0 |      100% |   100% |
| No fuel rise      |              4 |               0 |               0 |      100% |   100% |
| Wrong fuel        |              2 |               0 |               0 |      100% |   100% |

These scores describe intentionally planted synthetic cases, **not real-world fraud detection accuracy**. Tests also evaluate additional seeds, boundary conditions, out-of-window readings and missing telemetry. No million-row latency benchmark is claimed.

GitHub Actions runs unit/API tests, browser tests, real PostgreSQL/ClickHouse integration tests and a complete Compose app health check. Database integration tests expect the default seeded demo dataset; use isolated test databases rather than a modified dataset.

## API

| Method | Endpoint                                                                  | Purpose                                                    |
| ------ | ------------------------------------------------------------------------- | ---------------------------------------------------------- |
| GET    | `/api/health`                                                             | Connectivity and active storage mode                       |
| GET    | `/api/config`                                                             | Rule thresholds and write-key requirement                  |
| GET    | `/api/exceptions?rule=&vehicle=&severity=&status=&from=&to=&page=&limit=` | Filtered list; max 100 results per page                    |
| GET    | `/api/exceptions/summary`                                                 | Global open counts and deduplicated risk totals            |
| GET    | `/api/exceptions/:id`                                                     | Transaction, vehicle, station, evidence and related flags  |
| GET    | `/api/exceptions/:id/telemetry?window=30`                                 | GPS and fuel series ±10–60 minutes                         |
| PATCH  | `/api/exceptions/:id`                                                     | JSON `{ "status": "open" \| "confirmed" \| "dismissed" }`  |
| POST   | `/api/detection/run`                                                      | Synchronous run with ID and counts; 409 if already running |
| GET    | `/api/detection/runs`                                                     | Latest 20 runs                                             |
| GET    | `/api/vehicles`, `/api/stations`                                          | Filter/reference data                                      |

Example:

```sh
curl 'http://localhost:3001/api/exceptions?rule=location_mismatch&status=open'
curl -X POST http://localhost:3001/api/detection/run
```

Validation returns 400 for unsupported filters/statuses or invalid windows, 404 for missing records and 409 for concurrent detection. SQL query values are parameterised; raw SQL is not accepted through the API.

## Configuration and boundaries

Copy `.env.example` to `.env` for local overrides. Node 22 loads it on startup; inherited environment variables take precedence. `STORAGE=memory` enables demo mode, otherwise the app uses both databases. Database URLs, credentials and port are configurable. Docker's default credentials are **local demo credentials** and all exposed ports bind to loopback.

Setting `API_WRITE_KEY` protects mutations with `X-API-Key`. The dashboard then provides a password input and retains it in tab-scoped session storage. This is a local/demo safeguard, not user authentication or role-based access control. Reads remain unauthenticated. Before public deployment, add proper authentication, HTTPS, review audit history, rate limiting, secret management and a queued detection worker. Do not expose the default database credentials publicly.

Maps use OpenStreetMap tiles and require network access; the interface reports tile failures while preserving vector evidence. Fonts use Google Fonts with local fallbacks. The application itself needs no paid API key.

Not implemented: live replay, AI-generated summaries/chat, incremental scheduling, driver risk scores or benchmark results. Those are future extensions rather than claimed features.

## Five-minute demo

1. Open the inbox and explain the two independent data sources.
2. Filter to **Location mismatch**. Open a critical case and compare the orange vehicle point with the station's 1 km circle.
3. Inspect the flat fuel chart on the same purchase: two independent rules triggered.
4. Show **Over capacity** and **Wrong fuel** for metadata-based checks.
5. Confirm one flag, rerun detection and show that its review status survives.
6. Open Detection runs, then run `npm run evaluate` to show planted-case precision and recall.

## Repository layout

```text
api/src/          Express API, rules, runner, memory/database adapters
generator/        Seeded simulation, database seeder and evaluation
db/               PostgreSQL schema and ClickHouse MergeTree DDL
web/src/          React dashboard, Leaflet map and Recharts evidence view
tests/            Rule/API, real-database and browser tests
.github/workflows CI including full Compose startup
```

AI-assisted implementation with OpenAI Codex. Automated checks and inspectable evidence are included so implementation claims can be verified rather than taken on trust.
