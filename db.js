const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'dashboard.db');

let db = null;

async function getDb() {
  if (db) return db;
  const SQL = await initSqlJs();
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  if (fs.existsSync(DB_PATH)) {
    db = new SQL.Database(fs.readFileSync(DB_PATH));
  } else {
    db = new SQL.Database();
  }
  db.run('PRAGMA foreign_keys=ON');
  db.run(`CREATE TABLE IF NOT EXISTS monthly_metrics (id INTEGER PRIMARY KEY AUTOINCREMENT, year INTEGER NOT NULL, month INTEGER NOT NULL, source TEXT NOT NULL, metric_key TEXT NOT NULL, metric_value REAL, metadata TEXT, created_at TEXT DEFAULT (datetime('now')), UNIQUE(year, month, source, metric_key))`);
  db.run(`CREATE TABLE IF NOT EXISTS media_placements (id INTEGER PRIMARY KEY AUTOINCREMENT, year INTEGER NOT NULL, quarter INTEGER NOT NULL, title TEXT NOT NULL, placement TEXT, campaign TEXT, ref TEXT, category TEXT, cost_pence INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')))`);
  db.run(`CREATE TABLE IF NOT EXISTS import_log (id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, file_name TEXT, rows_imported INTEGER DEFAULT 0, status TEXT DEFAULT 'success', message TEXT, created_at TEXT DEFAULT (datetime('now')))`);
  save();
  return db;
}

function save() {
  if (db) fs.writeFileSync(DB_PATH, Buffer.from(db.export()));
}

function run(sql, params = []) {
  if (!db) throw new Error('DB not initialized');
  db.run(sql, params);
  save();
}

function all(sql, params = []) {
  if (!db) throw new Error('DB not initialized');
  const stmt = db.prepare(sql);
  if (params.length) stmt.bind(params);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

function get(sql, params = []) {
  const rows = all(sql, params);
  return rows[0] || null;
}

function transaction(fn) {
  db.run('BEGIN');
  try { fn(); db.run('COMMIT'); save(); }
  catch (e) { db.run('ROLLBACK'); throw e; }
}

module.exports = { getDb, run, all, get, transaction, save, DB_PATH };