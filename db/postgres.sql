CREATE TABLE IF NOT EXISTS vehicles (
 id integer PRIMARY KEY, plate text UNIQUE NOT NULL, make_model text NOT NULL,
 fuel_type text NOT NULL CHECK (fuel_type IN ('petrol','diesel')), tank_capacity_l real NOT NULL CHECK(tank_capacity_l>0)
);
CREATE TABLE IF NOT EXISTS stations (id integer PRIMARY KEY, name text NOT NULL, brand text NOT NULL, lat double precision NOT NULL, lon double precision NOT NULL, fuel_types_sold text[] NOT NULL);
CREATE TABLE IF NOT EXISTS fuel_cards (id integer PRIMARY KEY, card_number_masked text NOT NULL, vehicle_id integer REFERENCES vehicles(id), driver_name text NOT NULL, status text NOT NULL);
CREATE TABLE IF NOT EXISTS transactions (
 id integer PRIMARY KEY, card_id integer REFERENCES fuel_cards(id), vehicle_id integer NOT NULL REFERENCES vehicles(id), station_id integer NOT NULL REFERENCES stations(id),
 ts timestamptz NOT NULL, litres real NOT NULL CHECK(litres>0), fuel_type text NOT NULL CHECK(fuel_type IN ('petrol','diesel')), amount_inr double precision NOT NULL CHECK(amount_inr>=0),
 ground_truth text[] NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS transaction_vehicle_time ON transactions(vehicle_id,ts);
CREATE TABLE IF NOT EXISTS detection_runs (id uuid PRIMARY KEY, started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz, status text NOT NULL DEFAULT 'running', txns_checked integer NOT NULL DEFAULT 0, exceptions_raised integer NOT NULL DEFAULT 0, data_gaps integer NOT NULL DEFAULT 0, duration_ms integer, error text);
CREATE TABLE IF NOT EXISTS assessments (transaction_id integer PRIMARY KEY REFERENCES transactions(id), data_quality text NOT NULL, missing jsonb NOT NULL, run_id uuid REFERENCES detection_runs(id));
CREATE TABLE IF NOT EXISTS exceptions (
 id text PRIMARY KEY, transaction_id integer NOT NULL REFERENCES transactions(id), rule text NOT NULL CHECK(rule IN ('location_mismatch','over_capacity','no_fuel_rise','wrong_fuel')),
 severity text NOT NULL CHECK(severity IN ('medium','high','critical')), evidence jsonb NOT NULL, explanation text NOT NULL,
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','confirmed','dismissed')), detected_at timestamptz NOT NULL DEFAULT now(), reviewed_at timestamptz, run_id uuid REFERENCES detection_runs(id), UNIQUE(transaction_id,rule)
);
CREATE INDEX IF NOT EXISTS exception_filters ON exceptions(status,rule,severity);
