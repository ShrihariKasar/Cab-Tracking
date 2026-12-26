CREATE TABLE IF NOT EXISTS admins (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  mobile_number TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  fcm_token TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS fixed_routes (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  route_name TEXT NOT NULL,
  origin_name TEXT NOT NULL,
  destination_name TEXT NOT NULL,
  departure_time TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS fixed_route_stops (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  route_id TEXT NOT NULL REFERENCES fixed_routes(id) ON DELETE CASCADE,
  stop_order INTEGER NOT NULL,
  stop_name TEXT NOT NULL,
  eta_offset_mins INTEGER NOT NULL DEFAULT 0,
  UNIQUE (route_id, stop_order)
);

CREATE TABLE IF NOT EXISTS fixed_route_members (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  route_id TEXT NOT NULL REFERENCES fixed_routes(id) ON DELETE CASCADE,
  stop_id TEXT NOT NULL REFERENCES fixed_route_stops(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  seat_number TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (route_id, customer_id)
);

CREATE TABLE IF NOT EXISTS drivers (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  mobile_number TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  photo_url TEXT,
  date_of_birth TEXT,
  home_address TEXT,
  office_address TEXT,
  consent_status TEXT NOT NULL DEFAULT 'GRANTED',
  account_status TEXT NOT NULL DEFAULT 'ACTIVE',
  availability_status TEXT NOT NULL DEFAULT 'OFFLINE',
  internet_connected INTEGER NOT NULL DEFAULT 0,
  gps_enabled INTEGER NOT NULL DEFAULT 0,
  fcm_token TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS fixed_routes (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  route_name TEXT NOT NULL,
  origin_name TEXT NOT NULL,
  destination_name TEXT NOT NULL,
  departure_time TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS fixed_route_stops (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  route_id TEXT NOT NULL REFERENCES fixed_routes(id) ON DELETE CASCADE,
  stop_order INTEGER NOT NULL,
  stop_name TEXT NOT NULL,
  eta_offset_mins INTEGER NOT NULL DEFAULT 0,
  UNIQUE (route_id, stop_order)
);

CREATE TABLE IF NOT EXISTS fixed_route_members (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  route_id TEXT NOT NULL REFERENCES fixed_routes(id) ON DELETE CASCADE,
  stop_id TEXT NOT NULL REFERENCES fixed_route_stops(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  seat_number TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (route_id, customer_id)
);

CREATE TABLE IF NOT EXISTS vehicles (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  driver_id TEXT NOT NULL UNIQUE REFERENCES drivers(id) ON DELETE CASCADE,
  registration_number TEXT NOT NULL UNIQUE,
  model TEXT NOT NULL,
  colour TEXT NOT NULL,
  car_type TEXT NOT NULL DEFAULT 'Sedan',
  total_seats INTEGER NOT NULL DEFAULT 4,
  occupied_seats TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS fixed_routes (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  route_name TEXT NOT NULL,
  origin_name TEXT NOT NULL,
  destination_name TEXT NOT NULL,
  departure_time TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS fixed_route_stops (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  route_id TEXT NOT NULL REFERENCES fixed_routes(id) ON DELETE CASCADE,
  stop_order INTEGER NOT NULL,
  stop_name TEXT NOT NULL,
  eta_offset_mins INTEGER NOT NULL DEFAULT 0,
  UNIQUE (route_id, stop_order)
);

CREATE TABLE IF NOT EXISTS fixed_route_members (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  route_id TEXT NOT NULL REFERENCES fixed_routes(id) ON DELETE CASCADE,
  stop_id TEXT NOT NULL REFERENCES fixed_route_stops(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  seat_number TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (route_id, customer_id)
);

CREATE TABLE IF NOT EXISTS rides (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  vehicle_id TEXT REFERENCES vehicles(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'RIDE_STARTED',
  start_time TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  end_time TEXT,
  start_latitude REAL,
  start_longitude REAL,
  end_latitude REAL,
  end_longitude REAL,
  pickup_address TEXT,
  destination_address TEXT,
  destination_latitude REAL,
  destination_longitude REAL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS driver_locations (
  driver_id TEXT PRIMARY KEY REFERENCES drivers(id) ON DELETE CASCADE,
  ride_id TEXT REFERENCES rides(id) ON DELETE SET NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  accuracy REAL NOT NULL DEFAULT 0,
  captured_at TEXT NOT NULL,
  last_synced_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ride_location_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ride_id TEXT NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
  driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  accuracy REAL NOT NULL DEFAULT 0,
  captured_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS consent_records (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id TEXT NOT NULL,
  role TEXT NOT NULL,
  user_age_years INTEGER NOT NULL,
  is_minor INTEGER NOT NULL DEFAULT 0,
  parent_name TEXT,
  parent_contact TEXT,
  verification_method TEXT,
  verification_code_hash TEXT,
  verification_reference TEXT,
  consent_status TEXT NOT NULL,
  granted_at TEXT,
  withdrawn_at TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS fixed_routes (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  route_name TEXT NOT NULL,
  origin_name TEXT NOT NULL,
  destination_name TEXT NOT NULL,
  departure_time TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS fixed_route_stops (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  route_id TEXT NOT NULL REFERENCES fixed_routes(id) ON DELETE CASCADE,
  stop_order INTEGER NOT NULL,
  stop_name TEXT NOT NULL,
  eta_offset_mins INTEGER NOT NULL DEFAULT 0,
  UNIQUE (route_id, stop_order)
);

CREATE TABLE IF NOT EXISTS fixed_route_members (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  route_id TEXT NOT NULL REFERENCES fixed_routes(id) ON DELETE CASCADE,
  stop_id TEXT NOT NULL REFERENCES fixed_route_stops(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  seat_number TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (route_id, customer_id)
);

CREATE TABLE IF NOT EXISTS privacy_preferences (
  subject_key TEXT PRIMARY KEY,
  analytics_consent INTEGER NOT NULL DEFAULT 0,
  session_replay_consent INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS email_suppression_list (
  email TEXT PRIMARY KEY,
  reason TEXT,
  unsubscribed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  mobile_number TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  date_of_birth TEXT,
  age_years INTEGER,
  consent_status TEXT NOT NULL DEFAULT 'GRANTED',
  home_address TEXT,
  office_address TEXT,
  preferred_pickup TEXT,
  preferred_drop TEXT,
  preferred_car_type TEXT DEFAULT 'Sedan',
  preferred_time TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS fixed_routes (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  route_name TEXT NOT NULL,
  origin_name TEXT NOT NULL,
  destination_name TEXT NOT NULL,
  departure_time TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS fixed_route_stops (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  route_id TEXT NOT NULL REFERENCES fixed_routes(id) ON DELETE CASCADE,
  stop_order INTEGER NOT NULL,
  stop_name TEXT NOT NULL,
  eta_offset_mins INTEGER NOT NULL DEFAULT 0,
  UNIQUE (route_id, stop_order)
);

CREATE TABLE IF NOT EXISTS fixed_route_members (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  route_id TEXT NOT NULL REFERENCES fixed_routes(id) ON DELETE CASCADE,
  stop_id TEXT NOT NULL REFERENCES fixed_route_stops(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  seat_number TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (route_id, customer_id)
);

CREATE TABLE IF NOT EXISTS ride_stops (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  ride_id TEXT NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
  stop_order INTEGER NOT NULL,
  stop_name TEXT NOT NULL,
  latitude REAL,
  longitude REAL,
  eta_time TEXT,
  delay_minutes INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (ride_id, stop_order)
);

CREATE TABLE IF NOT EXISTS ride_bookings (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  ride_id TEXT NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  pickup_stop TEXT NOT NULL,
  drop_stop TEXT NOT NULL,
  pickup_stop_order INTEGER NOT NULL DEFAULT 1,
  drop_stop_order INTEGER NOT NULL DEFAULT 2,
  seat_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'CONFIRMED',
  delay_minutes INTEGER NOT NULL DEFAULT 0,
  delay_reason TEXT,
  booking_otp TEXT,
  otp_verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (ride_id, customer_id)
);

CREATE TABLE IF NOT EXISTS seat_switch_requests (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  booking_id TEXT NOT NULL REFERENCES ride_bookings(id) ON DELETE CASCADE,
  ride_id TEXT NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
  requester_customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  from_seat TEXT NOT NULL,
  to_seat TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  resolved_by TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS fixed_routes (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  route_name TEXT NOT NULL,
  origin_name TEXT NOT NULL,
  destination_name TEXT NOT NULL,
  departure_time TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS fixed_route_stops (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  route_id TEXT NOT NULL REFERENCES fixed_routes(id) ON DELETE CASCADE,
  stop_order INTEGER NOT NULL,
  stop_name TEXT NOT NULL,
  eta_offset_mins INTEGER NOT NULL DEFAULT 0,
  UNIQUE (route_id, stop_order)
);

CREATE TABLE IF NOT EXISTS fixed_route_members (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  route_id TEXT NOT NULL REFERENCES fixed_routes(id) ON DELETE CASCADE,
  stop_id TEXT NOT NULL REFERENCES fixed_route_stops(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  seat_number TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (route_id, customer_id)
);
