require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const db = require('./db');

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Init DB then start server
async function start() {
  await db.getDb();
  console.log('DB ready at', db.DB_PATH);

  // ── GA4 endpoint ──
  app.get('/api/ga4', async (req, res) => {
    try {
      const year = parseInt(req.query.year) || new Date().getFullYear();
      const quarter = parseInt(req.query.quarter) || 0;
      const ga4Key = process.env.GA4_CLIENT_JSON;

      if (!ga4Key) {
        const rows = db.all(`SELECT month, metric_key, metric_value FROM monthly_metrics WHERE year = ? AND source = 'ga4'`, [year]);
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

      // Monthly data
      const monthlyPayload = {
        dateRanges: [{ startDate, endDate }],
        metrics: [{ name: 'sessions' }, { name: 'totalUsers' }, { name: 'screenPageViews' }],
        dimensions: [{ name: 'month' }],
      };
      const monthlyResp = await fetch(
        `https://analyticsdata.googleapis.com/v1beta/properties/${process.env.GA4_PROPERTY_ID || '360955693'}:runReport`,
        { method: 'POST', headers: { Authorization: `Bearer ${token.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(monthlyPayload) }
      );
      const monthlyData = await monthlyResp.json();
      if (!monthlyResp.ok) return res.status(400).json({ error: monthlyData });

      const byMonth = {};
      let totalSessions = 0, totalUsers = 0, totalPageViews = 0;
      for (const row of monthlyData.rows || []) {
        const m = parseInt(row.dimensionValues[0].value);
        const sessions = parseInt(row.metricValues[0].value) || 0;
        const users = parseInt(row.metricValues[1].value) || 0;
        const pageViews = parseInt(row.metricValues[2].value) || 0;
        byMonth[m] = { sessions, users, pageViews };
        totalSessions += sessions; totalUsers += users; totalPageViews += pageViews;
        db.run(`INSERT OR REPLACE INTO monthly_metrics (year, month, source, metric_key, metric_value) VALUES (?, ?, 'ga4', ?, ?)`, [year, m, 'sessions', sessions]);
        db.run(`INSERT OR REPLACE INTO monthly_metrics (year, month, source, metric_key, metric_value) VALUES (?, ?, 'ga4', ?, ?)`, [year, m, 'users', users]);
        db.run(`INSERT OR REPLACE INTO monthly_metrics (year, month, source, metric_key, metric_value) VALUES (?, ?, 'ga4', ?, ?)`, [year, m, 'pageViews', pageViews]);
      }

      // Source/medium breakdown
      let sources = [];
      try {
        const sourcePayload = {
          dateRanges: [{ startDate, endDate }],
          dimensions: [{ name: 'sessionSource' }, { name: 'sessionMedium' }],
          metrics: [{ name: 'sessions' }, { name: 'totalUsers' }],
          limit: 20,
        };
        const sourceResp = await fetch(
          `https://analyticsdata.googleapis.com/v1beta/properties/${process.env.GA4_PROPERTY_ID || '360955693'}:runReport`,
          { method: 'POST', headers: { Authorization: `Bearer ${token.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(sourcePayload) }
        );
        const sourceData = await sourceResp.json();
        if (sourceResp.ok) {
          sources = (sourceData.rows || []).map(r => ({
            source: r.dimensionValues[0].value,
            medium: r.dimensionValues[1].value,
            sessions: parseInt(r.metricValues[0].value) || 0,
            users: parseInt(r.metricValues[1].value) || 0,
          }));
        }
      } catch (e) { /* source breakdown non-critical */ }

      res.json({ status: 'live', byMonth, sources, totals: { sessions: totalSessions, users: totalUsers, pageViews: totalPageViews } });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // ── Typeform endpoint ──
  app.get('/api/typeform', async (req, res) => {
    try {
      const year = parseInt(req.query.year) || new Date().getFullYear();
      const quarter = parseInt(req.query.quarter) || 0;
      const tfPat = process.env.TYPEFORM_PAT;
      if (!tfPat) return res.json({ status: 'no_token', message: 'TYPEFORM_PAT not set' });

      let startDate, endDate;
      if (quarter > 0) {
        startDate = `${year}-${String((quarter-1)*3+1).padStart(2,'0')}-01T00:00:00Z`;
        endDate = `${year}-${String(quarter*3).padStart(2,'0')}-${new Date(year, quarter*3, 0).getDate()}T23:59:59Z`;
      } else {
        startDate = `${year}-01-01T00:00:00Z`; endDate = `${year}-12-31T23:59:59Z`;
      }

      const formId = req.query.form || 'xDagRbI6';
      const url = `https://api.typeform.com/forms/${formId}/responses?page_size=1000&completed=true&since=${startDate}&until=${endDate}`;
      const response = await fetch(url, { headers: { Authorization: `Bearer ${tfPat}` } });
      const data = await response.json();
      if (!response.ok) return res.status(400).json({ error: data });

      const byMonth = {};
      for (const item of data.items || []) {
        const d = new Date(item.submitted_at);
        const m = d.getMonth() + 1;
        byMonth[m] = (byMonth[m] || 0) + 1;
      }

      // Cache in DB
      for (const [m, count] of Object.entries(byMonth)) {
        db.run(`INSERT OR REPLACE INTO monthly_metrics (year, month, source, metric_key, metric_value) VALUES (?, ?, 'typeform', 'applications', ?)`, [year, parseInt(m), count]);
      }
      res.json({ status: 'ok', formId, total: data.total_items || 0, byMonth });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // ── Google Ads endpoint ──
  app.get('/api/google-ads', async (req, res) => {
    try {
      const year = parseInt(req.query.year) || new Date().getFullYear();
      const quarter = parseInt(req.query.quarter) || 0;
      const adsKey = process.env.GOOGLE_ADS_CLIENT_JSON;

      if (!adsKey) return res.json({ status: 'no_token', message: 'GOOGLE_ADS_CLIENT_JSON not set' });

      const { OAuth2Client } = require('google-auth-library');
      const oauth = new OAuth2Client({
        clientId: process.env.GOOGLE_ADS_CLIENT_ID,
        clientSecret: process.env.GOOGLE_ADS_CLIENT_SECRET,
      });
      oauth.setCredentials({ refresh_token: JSON.parse(adsKey).refresh_token });
      const token = await oauth.getAccessToken();
      const customerId = process.env.GOOGLE_ADS_CUSTOMER_ID || '1387152731';

      let startDate, endDate;
      if (quarter > 0) {
        startDate = `${year}-${String((quarter-1)*3+1).padStart(2,'0')}-01`;
        endDate = `${year}-${String(quarter*3).padStart(2,'0')}-${new Date(year, quarter*3, 0).getDate()}`;
      } else {
        startDate = `${year}-01-01`; endDate = `${year}-12-31`;
      }

      const query = `SELECT segments.month, metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions, metrics.average_cpc, metrics.ctr FROM customer WHERE segments.date >= '${startDate}' AND segments.date <= '${endDate}'`;

      const response = await fetch(
        `https://googleads.googleapis.com/v26/customers/${customerId}/googleAds:searchStream`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ query })
        }
      );
      const data = await response.json();
      if (!response.ok) return res.status(400).json({ error: data, status: 'api_error' });

      const byMonth = {};
      let totals = { cost: 0, clicks: 0, impressions: 0, conversions: 0 };

      for (const rowSet of Array.isArray(data) ? data : [data]) {
        for (const row of rowSet.results || []) {
          const m = parseInt((row.segments?.month || '').replace('-', ''));
          const cost = (row.metrics?.costMicros || 0) / 1_000_000;
          const clicks = parseInt(row.metrics?.clicks) || 0;
          const imps = parseInt(row.metrics?.impressions) || 0;
          const conv = row.metrics?.conversions || 0;
          if (!byMonth[m]) byMonth[m] = { cost: 0, clicks: 0, impressions: 0, conversions: 0 };
          byMonth[m].cost += cost;
          byMonth[m].clicks += clicks;
          byMonth[m].impressions += imps;
          byMonth[m].conversions += conv;
          totals.cost += cost; totals.clicks += clicks; totals.impressions += imps; totals.conversions += conv;
        }
      }

      // Cache in DB
      for (const [m, vals] of Object.entries(byMonth)) {
        db.run(`INSERT OR REPLACE INTO monthly_metrics (year, month, source, metric_key, metric_value) VALUES (?, ?, 'google_ads', 'ad_cost', ?)`, [year, parseInt(m), Math.round(vals.cost * 100) / 100]);
        db.run(`INSERT OR REPLACE INTO monthly_metrics (year, month, source, metric_key, metric_value) VALUES (?, ?, 'google_ads', 'ad_clicks', ?)`, [year, parseInt(m), vals.clicks]);
        db.run(`INSERT OR REPLACE INTO monthly_metrics (year, month, source, metric_key, metric_value) VALUES (?, ?, 'google_ads', 'ad_impressions', ?)`, [year, parseInt(m), vals.impressions]);
        db.run(`INSERT OR REPLACE INTO monthly_metrics (year, month, source, metric_key, metric_value) VALUES (?, ?, 'google_ads', 'ad_conversions', ?)`, [year, parseInt(m), vals.conversions]);
      }

      res.json({ status: 'live', customerId, byMonth, totals });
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
        metrics = db.all(`SELECT month, metric_key, metric_value FROM monthly_metrics WHERE year = ? AND month IN (${months.join(',')})`, [year]);
      } else {
        metrics = db.all(`SELECT month, metric_key, metric_value FROM monthly_metrics WHERE year = ?`, [year]);
      }

      const byMonth = {};
      const totals = {};
      for (const m of metrics) {
        if (!byMonth[m.month]) byMonth[m.month] = {};
        byMonth[m.month][m.metric_key] = m.metric_value;
        totals[m.metric_key] = (totals[m.metric_key] || 0) + m.metric_value;
      }

      let media = [];
      if (quarter > 0) {
        media = db.all(`SELECT * FROM media_placements WHERE year = ? AND quarter = ?`, [year, quarter]);
      }

      res.json({ year, quarter, byMonth, totals, media });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // ── Upsert metric ──
  app.post('/api/metrics', (req, res) => {
    try {
      const { year, month, source, metric_key, metric_value, metadata } = req.body;
      db.run(`INSERT OR REPLACE INTO monthly_metrics (year, month, source, metric_key, metric_value, metadata) VALUES (?, ?, ?, ?, ?, ?)`,
        [year, month, source || 'manual', metric_key, metric_value, metadata ? JSON.stringify(metadata) : null]);
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // ── Import PDF data ──
  app.post('/api/import/pdf-data', (req, res) => {
    try {
      const { year, data } = req.body;
      db.transaction(() => {
        for (const d of data) {
          db.run(`INSERT OR REPLACE INTO monthly_metrics (year, month, source, metric_key, metric_value) VALUES (?, ?, 'pdf_import', ?, ?)`,
            [year, d.month, d.metric_key, d.metric_value]);
        }
        db.run(`INSERT INTO import_log (source, file_name, rows_imported) VALUES ('pdf_import', ?, ?)`,
          [req.body.file_name || 'unknown', data.length]);
      });
      res.json({ success: true, rows: data.length });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // ── Import log ──
  app.get('/api/imports', (req, res) => {
    res.json(db.all('SELECT * FROM import_log ORDER BY created_at DESC LIMIT 50'));
  });

  const PORT = process.env.PORT || 3001;
  app.listen(PORT, () => console.log(`JM Dashboard running on :${PORT}`));
}

start().catch(e => { console.error('Failed to start:', e); process.exit(1); });