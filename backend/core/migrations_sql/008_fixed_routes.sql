CREATE TABLE IF NOT EXISTS fixed_routes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id UUID NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  route_name VARCHAR(150) NOT NULL,
  origin_name VARCHAR(250) NOT NULL,
  destination_name VARCHAR(250) NOT NULL,
  departure_time VARCHAR(32),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fixed_route_stops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id UUID NOT NULL REFERENCES fixed_routes(id) ON DELETE CASCADE,
  stop_order INTEGER NOT NULL,
  stop_name VARCHAR(250) NOT NULL,
  eta_offset_mins INTEGER NOT NULL DEFAULT 0,
  UNIQUE (route_id, stop_order)
);

CREATE TABLE IF NOT EXISTS fixed_route_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id UUID NOT NULL REFERENCES fixed_routes(id) ON DELETE CASCADE,
  stop_id UUID NOT NULL REFERENCES fixed_route_stops(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  seat_number VARCHAR(16) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (route_id, customer_id)
);
