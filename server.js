require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const db = require('./db');

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ── GA4 endpoint ──
app.get('/api/ga4', async (req, res) => {
  try {
    const year = parseInt(req.query.year) || new Date().getFullYear();
    const quarter = parseInt(req.query.quarter) || 0;
    const ga4Key = process.env.GA4_CLIENT_JSON;

    if (!ga4Key) {
      // Return from DB if no live key
      const rows = db.prepare(`SELECT month, metric_key, metric_value FROM monthly_metrics WHERE year = ? AND source = 'ga4'`).all(year);
      return res.json({ status: 'db', data: rows });
    }

    const { OAuth2Client } = require('google-auth-library');
    const oauth = new OAuth2Client({
      clientId: process.env.GA4_CLIENT_ID,
      clientSecret: process.env.GA4_CLIENT_SECRET,
    });
    oauth.setCredentials({ refresh_token: JSON.parse(ga4Key).refresh_token });
    const token = await oauth.getAccessToken();

    let startDate, endDate;
    if (quarter > 0) {
      startDate = `${year}-${String((quarter-1)*3+1).padStart(2,'0')}-01`;
      endDate = `${year}-${String(quarter*3).padStart(2,'0')}-${new Date(year, quarter*3, 0).getDate()}`;
    } else {
      startDate = `${year}-01-01`;
      endDate = `${year}-12-31`;
    }

    const body = JSON.stringify({
      dateRanges: [{ startDate, endDate }],
      metrics: [{ name: 'sessions' }, { name: 'totalUsers' }, { name: 'screenPageViews' }],
      dimensions: [{ name: 'month' }],
    });

    const response = await fetch(
      `https://analyticsdata.googleapis.com/v1beta/properties/${process.env.GA4_PROPERTY_ID || '360955693'}:runReport`,
      { method: 'POST', headers: { Authorization: `Bearer ${token.token}`, 'Content-Type': 'application/json' }, body }
    );
    const data = await response.json();
    if (!response.ok) return res.status(400).json({ error: data });

    const byMonth = {};
    let totalSessions = 0, totalUsers = 0, totalPageViews = 0;
    for (const row of data.rows || []) {
      const m = parseInt(row.dimensionValues[0].value);
      const sessions = parseInt(row.metricValues[0].value) || 0;
      const users = parseInt(row.metricValues[1].value) || 0;
      const pageViews = parseInt(row.metricValues[2].value) || 0;
      byMonth[m] = { sessions, users, pageViews };
      totalSessions += sessions; totalUsers += users; totalPageViews += pageViews;

      // Store in DB
      const upsert = db.prepare(`INSERT OR REPLACE INTO monthly_metrics (year, month, source, metric_key, metric_value) VALUES (?, ?, 'ga4', ?, ?)`);
      upsert.run(year, m, 'sessions', sessions);
      upsert.run(year, m, 'users', users);
      upsert.run(year, m, 'pageViews', pageViews);
    }

    res.json({ status: 'live', byMonth, totals: { sessions: totalSessions, users: totalUsers, pageViews: totalPageViews } });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Dashboard stats endpoint ──
app.get('/api/stats', (req, res) => {
  try {
    const year = parseInt(req.query.year) || new Date().getFullYear();
    const quarter = parseInt(req.query.quarter) || 0;

    let metrics;
    if (quarter > 0) {
      const months = [(quarter-1)*3+1, (quarter-1)*3+2, (quarter-1)*3+3];
      metrics = db.prepare(`SELECT month, metric_key, metric_value FROM monthly_metrics WHERE year = ? AND month IN (${months.join(',')})`).all(year);
    } else {
      metrics = db.prepare(`SELECT month, metric_key, metric_value FROM monthly_metrics WHERE year = ?`).all(year);
    }

    // Aggregate
    const byMonth = {};
    const totals = {};
    for (const m of metrics) {
      if (!byMonth[m.month]) byMonth[m.month] = {};
      byMonth[m.month][m.metric_key] = m.metric_value;
      totals[m.metric_key] = (totals[m.metric_key] || 0) + m.metric_value;
    }

    // Media placements
    let media = [];
    if (quarter > 0) {
      media = db.prepare(`SELECT * FROM media_placements WHERE year = ? AND quarter = ?`).all(year, quarter);
    }

    res.json({ year, quarter, byMonth, totals, media });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Admin: upsert metric ──
app.post('/api/metrics', (req, res) => {
  try {
    const { year, month, source, metric_key, metric_value, metadata } = req.body;
    const upsert = db.prepare(`INSERT OR REPLACE INTO monthly_metrics (year, month, source, metric_key, metric_value, metadata) VALUES (?, ?, ?, ?, ?, ?)`);
    upsert.run(year, month, source || 'manual', metric_key, metric_value, metadata ? JSON.stringify(metadata) : null);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Import: PDF data (called from Hermes) ──
app.post('/api/import/pdf-data', (req, res) => {
  try {
    const { year, quarter, data } = req.body; // data is array of {month, metric_key, metric_value}
    const upsert = db.prepare(`INSERT OR REPLACE INTO monthly_metrics (year, month, source, metric_key, metric_value) VALUES (?, ?, 'pdf_import', ?, ?)`);
    const log = db.prepare(`INSERT INTO import_log (source, file_name, rows_imported) VALUES ('pdf_import', ?, ?)`);

    const tx = db.transaction(() => {
      for (const d of data) upsert.run(year, d.month, d.metric_key, d.metric_value);
      log.run(req.body.file_name || 'unknown', data.length);
    });
    tx();
    res.json({ success: true, rows: data.length });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Import log ──
app.get('/api/imports', (req, res) => {
  res.json(db.prepare('SELECT * FROM import_log ORDER BY created_at DESC LIMIT 50').all());
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`JM Dashboard running on :${PORT}`));