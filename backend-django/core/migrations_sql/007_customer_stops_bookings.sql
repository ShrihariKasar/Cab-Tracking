CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mobile_number VARCHAR(32) NOT NULL UNIQUE,
  full_name VARCHAR(150) NOT NULL,
  password_hash TEXT NOT NULL,
  date_of_birth DATE,
  age_years INTEGER,
  consent_status VARCHAR(32) NOT NULL DEFAULT 'GRANTED',
  home_address VARCHAR(300),
  office_address VARCHAR(300),
  preferred_pickup VARCHAR(200),
  preferred_drop VARCHAR(200),
  preferred_car_type VARCHAR(32) DEFAULT 'Sedan',
  preferred_time VARCHAR(32),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ride_stops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id UUID NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
  stop_order INTEGER NOT NULL,
  stop_name VARCHAR(250) NOT NULL,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  eta_time TIMESTAMPTZ,
  delay_minutes INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (ride_id, stop_order)
);

CREATE INDEX IF NOT EXISTS idx_ride_stops_ride ON ride_stops (ride_id, stop_order);

CREATE TABLE IF NOT EXISTS ride_bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id UUID NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  pickup_stop VARCHAR(250) NOT NULL,
  drop_stop VARCHAR(250) NOT NULL,
  pickup_stop_order INTEGER NOT NULL DEFAULT 1,
  drop_stop_order INTEGER NOT NULL DEFAULT 2,
  seat_number VARCHAR(16) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'CONFIRMED',
  delay_minutes INTEGER NOT NULL DEFAULT 0,
  delay_reason VARCHAR(250),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (ride_id, customer_id)
);

CREATE INDEX IF NOT EXISTS idx_ride_bookings_ride ON ride_bookings (ride_id, status);
CREATE INDEX IF NOT EXISTS idx_ride_bookings_customer ON ride_bookings (customer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS seat_switch_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES ride_bookings(id) ON DELETE CASCADE,
  ride_id UUID NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
  requester_customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  from_seat VARCHAR(16) NOT NULL,
  to_seat VARCHAR(16) NOT NULL,
  reason VARCHAR(300) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
  resolved_by VARCHAR(32),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_seat_switch_ride ON seat_switch_requests (ride_id, status);
