const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'dashboard.db');

// Ensure data directory exists
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Schema
db.exec(`
  CREATE TABLE IF NOT EXISTS quarterly_metrics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    year INTEGER NOT NULL,
    quarter INTEGER NOT NULL,
    source TEXT NOT NULL,  -- 'ga4', 'typeform', 'google_ads', 'manual', 'pdf_import', 'email_import'
    metric_key TEXT NOT NULL,
    metric_value REAL,
    metadata TEXT,  -- JSON for complex data (media placements, etc.)
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(year, quarter, source, metric_key)
  );

  CREATE TABLE IF NOT EXISTS monthly_metrics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    source TEXT NOT NULL,
    metric_key TEXT NOT NULL,
    metric_value REAL,
    metadata TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(year, month, source, metric_key)
  );

  CREATE TABLE IF NOT EXISTS media_placements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    year INTEGER NOT NULL,
    quarter INTEGER NOT NULL,
    title TEXT NOT NULL,
    placement TEXT,
    campaign TEXT,
    ref TEXT,
    category TEXT,
    cost_pence INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS import_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL,
    file_name TEXT,
    rows_imported INTEGER DEFAULT 0,
    status TEXT DEFAULT 'success',
    message TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
`);

module.exports = db;