# Jersey Mutual marketing report

Monthly and quarterly reporting on a Postgres dataset. Runs as its own Railway service with
root directory `/reporting`. The original dashboard in the repository root is separate.

**This repository is public. Never commit client figures or secrets.** Data is loaded into the
database through the import endpoint; `seed*.json` is ignored by git.

## Variables

| Name | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection |
| `REPORT_PASSWORD` | Password for the report. Changing it signs everyone out |
| `SESSION_SECRET` | Signs the login cookie |
| `IMPORT_TOKEN` | Bearer token for `/api/import`, `/api/sync` and `/api/legacy` |
| `OLD_DASHBOARD_URL` | Optional. Its stored data is copied once into `legacy_snapshot` |
| `TYPEFORM_PAT`, `GA4_*`, `GOOGLE_ADS_*` | Live sources, same names as the original dashboard |
| `GOOGLE_ADS_DEVELOPER_TOKEN` | Sent to the Google Ads API when set |
| `TYPEFORM_CONTACT_FORM`, `TYPEFORM_CALLBACK_FORM` | Optional form ids, adds those enquiry routes |

## Data

Live sources sync at start-up and every six hours, for months from `LIVE_FROM` (default
2026-09-01). Earlier months are verified history. `metrics` keeps every source's value and the
`monthly_report` view picks one: 0 known gap or manual correction, 1 verified report, 2 live API,
3 fallback. Quarterly applications use the published quarterly reports where they exist.

    curl -X POST "$URL/api/import" -H "Authorization: Bearer $IMPORT_TOKEN" \
      -H 'Content-Type: application/json' --data-binary @seed.json

`npm test` covers the period arithmetic.
