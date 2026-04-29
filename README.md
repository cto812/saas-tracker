# KMC · SaaS Subscription Tracker

A lightweight, static web app to **track, approve, and govern SaaS subscriptions** across departments and clients. Built to control budget, monitor renewals, and prevent unmanaged online subscriptions from quietly auto-renewing.

Branded with the **KMC color palette** (Deep Navy, Orange, Light Blue, Rich Black, White) and **Barlow Condensed** display type.

No backend. No build step. No frameworks. Just static files — drop the folder on GitHub Pages and go.

---

## What it does

- **Onboarding form** — capture every detail of a new SaaS request (purpose, department, client, requester, term type, costs, renewal/cancellation rules)
- **Approval workflow** — track records through SOC review and final acceptance
- **Dashboard** — KPIs for active subscriptions, pending approvals, monthly/annual spend, upcoming renewals (30/60/90 days), spend by department, subscriptions by client and status
- **List view** — searchable, filterable, sortable table with rows highlighted when a renewal is near or the cancellation deadline has passed
- **Action items** — automatically surface subscriptions where the cancellation window is open, the deadline has already passed, or required cancellation email is missing
- **Data ownership** — export everything to JSON, import from JSON, load sample data, or clear all data

---

## File tree

```
kmc-saas-tracker/
├── index.html                        # Single-page app shell (all 4 views)
├── styles.css                        # KMC-branded theme
├── app.js                            # Storage, business logic, rendering
├── .nojekyll                         # Tells GitHub Pages to serve files as-is
├── assets/
│   └── kmc-logo.svg                  # KMC logo (white version)
├── data/
│   └── sample-subscriptions.json     # 12 demo records, loadable from Data tab
└── README.md
```

---

## 🚀 One-step deployment to GitHub Pages

1. **Create a new repo** on GitHub (e.g. `kmc-saas-tracker`) — public or private both work for Pages on a paid plan.
2. **Upload all files** from this folder to the repo root, preserving the `assets/` and `data/` subfolders. The fastest way: drag the entire folder contents into GitHub's web upload UI, then **Commit changes**.
3. In your repo, go to **Settings → Pages**.
4. Under **Source**, select **Deploy from a branch**, choose `main` and `/ (root)`, then **Save**.

Live at `https://<your-org>.github.io/<repo-name>/` in ~30–60 seconds. No build, no Node, no npm.

> The included `.nojekyll` file disables Jekyll processing on GitHub Pages, so the `assets/` folder serves correctly without renaming.

### Local preview

Because the app fetches `data/sample-subscriptions.json`, opening `index.html` directly via `file://` will block the sample-data load in some browsers. Run a quick local server instead:

```bash
# Python 3
python3 -m http.server 8000

# Node
npx serve .
```

Then visit `http://localhost:8000`.

---

## Brand application

| Token | Color | Hex | Usage |
|---|---|---|---|
| Deep Navy | ![](https://placehold.co/12x12/001738/001738.png) | `#001738` | Header, panels, table, form surface |
| Rich Black | ![](https://placehold.co/12x12/111622/111622.png) | `#111622` | Accent KPI cards, table headers |
| Orange | ![](https://placehold.co/12x12/FF7200/FF7200.png) | `#FF7200` | Primary CTA, eyebrows, accent bars, focus states |
| Light Blue | ![](https://placehold.co/12x12/CEDDEF/CEDDEF.png) | `#CEDDEF` | Page background |
| White | — | `#FFFFFF` | Text on dark surfaces only |

**Display font**: Barlow Condensed (weights 600–700) — uppercase, tight tracking, matches the look of KMC's brand guide headlines.
**Body font**: Inter — clean and neutral for all UI text.
**Numeric font**: JetBrains Mono — for IDs, costs, sizes.

---

## How data is stored

By default, all records live in the **browser's `localStorage`** under the key `kmc-saas-tracker.v1.records`. This means:

- Data stays on the device that entered it. It is **not** synced across browsers, devices, or users.
- Clearing browser data will erase records — **always export regularly**.
- The `data/sample-subscriptions.json` file ships with the repo for demo purposes only; it is not the live datastore.

For a small team, the recommended workflow is:

1. One person maintains the canonical record on their machine.
2. They export to JSON regularly and commit `data/subscriptions.json` (renamed) back to the repo.
3. Other team members import that JSON to view the latest snapshot.

---

## Import / Export

The Data tab provides two backup formats — **JSON** for full fidelity, **CSV** for spreadsheet workflows.

### JSON · Full Backup &amp; Restore

- **Export to JSON** — downloads `kmc-saas-subscriptions-YYYY-MM-DD.json`. Preserves every field exactly. Use this as your primary backup.
- **Import from JSON** — accepts either:
  - The full export shape: `{ "exportedAt": "...", "records": [...] }`
  - A bare array: `[ { ... }, { ... } ]`

  JSON import **replaces** all existing records.

### CSV · Spreadsheet Workflow

- **Export to CSV** — downloads a UTF-8 CSV with a BOM (so Excel detects encoding correctly). All 28 fields, one record per row.
- **Download Empty Template** — a CSV with just the header row plus one example row, to use as a starting point.
- **Import / Mass Update from CSV** — uploads a CSV and **merges** with existing data:
  - Rows with an `id` that matches an existing record → that record is **updated** (only fields with non-empty values overwrite the existing values, so blank cells in your spreadsheet are ignored).
  - Rows with no `id` (or an `id` that doesn't match) → added as **new** records (a new id is generated).
  - Existing records that aren't in the CSV → kept unchanged.
  - Rows with no `name` → skipped.

  This makes the CSV workflow ideal for: bulk price updates, batch status changes after a quarterly review, or onboarding a list of newly approved SaaS in one shot.

  **Recommended workflow:** Export to CSV → edit in Excel/Sheets → re-import. Don't touch the `id` column on rows you want to update.

### Sample Data &amp; Clear

- **Load Sample Data** — fetches `data/sample-subscriptions.json` and replaces current records.
- **Clear All Data** — wipes `localStorage` (with confirmation).

---

## How to customize departments, statuses, and fields

All customization happens in two files:

### Departments

Department values are free-text in the form, but the `<datalist id="dept-list">` in `index.html` provides quick suggestions. Edit the `<option>` entries to match KMC's actual departments.

### Statuses

Edit the `STATUSES` array near the top of `app.js`:

```js
const STATUSES = [
  'New Request',
  'Pending SOC Review',
  // ...
];
```

Then update the `STATUS_BADGE_CLASS` map directly below it, and the `<select id="f-status">` options in `index.html`.

To change badge colors, look at `.badge-active`, `.badge-new`, etc. in `styles.css`.

### Fields

To add a custom field:

1. Add the input in `index.html` inside the appropriate `<fieldset>`.
2. Add the read/write line in `readForm()` and `fillForm()` in `app.js`.
3. (Optional) Surface it in the table inside `renderList()`.

---

## Business logic

The app computes these values automatically:

- **Days until renewal** — from today to `renewalDate`.
- **Cancellation window open** — when `daysUntilRenewal <= cancelNoticeDays`.
- **Cancellation deadline passed** — when `daysUntilRenewal < cancelNoticeDays` and the renewal hasn't happened yet (you can no longer cancel without auto-renewing).
- **Monthly / annual spend by department** — summed across `Approved / Active` records only.
- **Upcoming renewals** — counts of active subscriptions renewing within 30 / 60 / 90 days.
- **Action items** — surfaces records that need attention: window open, deadline passed, missing cancellation email.

Records that are not `Approved / Active` do not contribute to spend or renewal counts (so trials, rejected requests, and cancelled subscriptions stay out of your budget figures).

---

## Limitations of static hosting

This is a deliberate MVP. You should know:

- **Single-user per browser.** No multi-user accounts, permissions, or audit log.
- **No automatic notifications.** The app does not send emails for upcoming renewals — you must check the dashboard.
- **No central database.** Data is local to each browser. Sharing requires JSON export/import or committing JSON to the repo.
- **No history.** Editing a record overwrites previous values. There's no diff or change log.
- **No file attachments.** Contracts and invoices must live elsewhere (Drive, SharePoint, etc.).

If any of these become blockers, consider the upgrade path below.

---

## Future upgrade path

The data shape is intentionally portable. When you outgrow `localStorage`, you can move to:

| Backend | Effort | When to choose it |
|---|---|---|
| **SQLite + a tiny Node API** | Low | Self-hosted, single source of truth, full SQL queries |
| **Supabase** | Low–Medium | Hosted Postgres, auth, row-level security, realtime — minimal code change |
| **Firebase** | Low | Hosted, simple auth, offline sync; good if you already use Google |
| **PostgreSQL + REST/GraphQL** | Medium–High | Full control, plugs into your existing data warehouse |

Migration path: export your JSON, write a one-time importer that maps each record into the target schema, then replace `loadRecords()` / `saveRecords()` in `app.js` with `fetch()` calls to your API. The rest of the UI doesn't need to change.

Other natural next steps:

- **Email reminders** via a daily Cloud Function / cron that scans the database for upcoming renewals.
- **Slack/Teams notifications** when a record enters `Pending SOC Review`.
- **SSO/OIDC** so each user signs in with their KMC identity.
- **Audit log** — append-only history of every status change.
- **Attachments** — store contracts in S3 / GCS and link to the record.
- **Approvals via signed URL** — let SOC and exec approvers click an email link to approve without logging in.

---

## License & attribution

KMC logo and brand colors are property of KMC. Code is provided as-is, no warranty — verify the business logic against your own renewal contracts before relying on it for cancellation decisions.
