# Jersey Mutual marketing report

Monthly and quarterly reporting on a Postgres dataset. Runs as its own Railway service with
root directory `/reporting`. The original dashboard in the repository root is separate.

**This repository is public. Never commit client figures or secrets.** Data is loaded into the
database through the import endpoint; `seed*.json` is ignored by git.

## Variables

| Name | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection |
| `ALLOWED_EMAILS` | Addresses that may sign in, separated by commas. Taking one off signs that person out |
| `RESEND_API_KEY` | Sends the login codes. A send-only key is enough |
| `LOGIN_FROM` | Sender of the login codes, on a domain verified in Resend |
| `SESSION_SECRET` | Signs the login cookie. Changing it signs everyone out |
| `IMPORT_TOKEN` | Bearer token for `/api/import`, `/api/sync` and `/api/legacy` |
| `OLD_DASHBOARD_URL` | Optional. Its stored data is copied once into `legacy_snapshot` |
| `TYPEFORM_PAT`, `GA4_*`, `GOOGLE_ADS_*` | Live sources, same names as the original dashboard |
| `GOOGLE_ADS_DEVELOPER_TOKEN` | Sent to the Google Ads API when set |
| `META_ACCESS_TOKEN`, `META_AD_ACCOUNT_ID` | Optional. Read-only access to one Meta ad account, for monthly spend, impressions and link clicks. `META_API_VERSION` defaults to v26.0 |
| `SITE_ENQUIRIES_URL`, `SITE_ENQUIRIES_TOKEN` | Optional. The website's `/api/enquiries/counts` address and its bearer token. Both are needed to count the website's own forms |
| `TYPEFORM_APPLICATION_FORMS` | Optional. Comma-separated application form ids, added together |
| `TYPEFORM_CONTACT_FORM`, `TYPEFORM_CALLBACK_FORM` | Optional form ids, adds those enquiry routes |

## Data

Live sources sync at start-up and every six hours. Typeform is the source of truth for
applications, contact forms and callbacks, and all its history is recounted each time. GA4 and
Google Ads refresh months from `LIVE_FROM` (default 2026-09-01); earlier months are verified
history. `metrics` keeps every source's value and the `monthly_report` view picks one: 0 Typeform
or known gap, 1 verified report, 2 live API, 3 fallback. Quarters add up their months. `published`
whole-quarter figures are used only where the months are not held. Published
applications from before the online form are ignored, because those reports counted every quote.

The website's own forms run beside Typeform. Their monthly totals are kept in `site_forms`, by form and by ad, and are
added to Typeform's counts on the page. If the website cannot be reached, or its split does not add up, the last figures stay.

Jersey Mutual's quotes, renewals and policy figures come from its Sales Activity reports and are
imported by hand: `metrics` for the monthly variables, `quote_sources` for where quotes came from.
Figures before March 2024 come from the hand-kept quotation log that came before those reports.
The `route_*` metrics are the referral, digital, offline and other split in Factory's monthly
campaign reports up to January 2024. They count quotes, so they never stand in for applications.

    curl -X POST "$URL/api/import" -H "Authorization: Bearer $IMPORT_TOKEN" \
      -H 'Content-Type: application/json' --data-binary @seed.json

### Closing Typeform

Typeform's monthly totals are held in `metrics` as numbers only, and never go down: if entries are deleted in Typeform, the
earlier total stays. To close the account, first run a last sync, check that it says `"ok":true` for Typeform, then remove
`TYPEFORM_PAT`. Without it Typeform is no longer read and its totals stay in the report. To correct a total by hand,
import it with source `Typeform` and rank 0.

    curl -X POST "$URL/api/sync" -H "Authorization: Bearer $IMPORT_TOKEN"

## Signing in

People enter their address and get a six-digit code by email. It lasts 10 minutes, works once and
allows five tries. Only `ALLOWED_EMAILS` are sent one; the page answers the same for any address.

`npm test` covers the period arithmetic and the login.

## Since January 2021

Factory began work in January 2021 (`START` in `public/periods.js`). Each figure is compared with
the average of every complete period from then up to the one before it, once there is a year of them.
The "Since 2021" view sets the first 12 complete months in a row against the latest 12, with 2020 as the year before where all 12 months are held. Counts from
the previous website's form are `annual` rows with section `old_form`. They are only mentioned in the
notes, because no full monthly record has been found.

"Yearly" gives each calendar year its own page. A finished year is totalled only when all 12 months are held. The
running year is to date, and compares its finished months with the same months of last year.

On the "Since 2021" view, "Year by year" shows a calendar year only when no month is missing. The current year shows
its figure so far, marked YTD, and any other gap shows n/a. "Digital enquiries" uses Typeform for every month it
covers and `digital_enquiries`, the figure in each monthly report, before that. A note starting "Minimum" marks a month
that counted only enquiries that led to a quote. The split by route is kept only for the years it was tracked.

## Budget

"Budget" sets the latest advertising plan against spend. The plan is `annual` rows in section `media_plan`: `plan` is a
line's amount for the financial year, `monthly` its monthly amount if it has one, and `first_month` the month of the
financial year (October is 1) that amount starts. Line names match `spend_items.item`. Spend comes from invoices. Until a
month is invoiced, Google Ads and Meta use the platform's own figure. Items in the groups `CSR activity` and
`Company notices` are listed apart, because other budgets pay for them.

Campaigns inside the paid social budget are `annual` rows in section `campaigns`: `line` is the name and dates, `kind` is
`on` or `not_started`, `value` the budget. A row's kind is part of its key, so delete the old row when a campaign starts.
