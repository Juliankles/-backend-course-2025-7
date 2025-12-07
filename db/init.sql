CREATE TABLE IF NOT EXISTS inventory (
  id          VARCHAR(50) PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT,
  photo_path  TEXT
);
