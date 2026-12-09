-- Clients & Bids (opt-in module "bids"): any business's client list, its own price list of products and services, and bids / quotes
-- with line items (cost, markup, price, tax), due dates and won / lost / no-bid tracking. Settings key 'bids' (letterhead, terms,
-- tax rate, numbering). Separate from Fenmorix's own vendor quoting (sales_*), which stays on the vendor's office install.
CREATE TABLE IF NOT EXISTS bid_clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'business' CHECK (kind IN ('business', 'government', 'person', 'other')),
  contacts jsonb NOT NULL DEFAULT '[]',
  email text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  state text NOT NULL DEFAULT '',
  zip text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS bid_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT '',
  unit text NOT NULL DEFAULT 'each',
  cost numeric(14,4) NOT NULL DEFAULT 0,
  price numeric(14,4) NOT NULL DEFAULT 0,
  taxable boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS bids (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number text NOT NULL UNIQUE,
  client_id uuid REFERENCES bid_clients(id),
  title text NOT NULL,
  project text NOT NULL DEFAULT '',              -- job / site / solicitation number
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'won', 'lost', 'no_bid', 'declined')),
  due_at timestamp,                              -- when the bid is due (wall clock)
  valid_until date,
  lines jsonb NOT NULL DEFAULT '[]',
  tax_rate numeric(7,4) NOT NULL DEFAULT 0,
  discount numeric(14,2) NOT NULL DEFAULT 0,
  totals jsonb NOT NULL DEFAULT '{}',            -- recomputed on the server from lines (src/bidsShared.js)
  notes text NOT NULL DEFAULT '',                -- printed on the bid
  internal_notes text NOT NULL DEFAULT '',
  terms text NOT NULL DEFAULT '',
  owner_id uuid REFERENCES users(id),            -- estimator
  revision int NOT NULL DEFAULT 0,
  copied_from uuid REFERENCES bids(id),
  sent_at timestamptz,
  decided_at timestamptz,
  lost_to text NOT NULL DEFAULT '',
  lost_reason text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bids_client ON bids (client_id);
CREATE INDEX IF NOT EXISTS bids_status ON bids (status, due_at);
CREATE TABLE IF NOT EXISTS bid_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid REFERENCES bid_clients(id) ON DELETE CASCADE,
  bid_id uuid REFERENCES bids(id) ON DELETE SET NULL,
  day date NOT NULL DEFAULT current_date,
  kind text NOT NULL DEFAULT 'note',
  note text NOT NULL DEFAULT '',
  hours numeric(6,2) NOT NULL DEFAULT 0,
  created_by uuid REFERENCES users(id),
  created_by_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bid_activity_client ON bid_activity (client_id, day DESC);
