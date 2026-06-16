# Take-Home

A self-contained slice of the eBOM (engineering Bill of Materials) Explorer:
React frontend + FastAPI backend + PostgreSQL 17, seeded with fake data.
Runs **entirely locally with Docker**

## Run it

```bash
docker compose up --build
```

| Service  | URL                                    | Notes                          |
|----------|----------------------------------------|--------------------------------|
| Frontend | http://localhost:3000                  | SPA, no login                  |
| API docs | http://localhost:8000/api/docs         | Swagger UI                     |
| Postgres | `localhost:5433` (user/pass/db `ebom`) | seeded on first boot           |

Stop with `docker compose down` (add `-v` to also wipe the database volume and
re-seed on the next start).

## Explore the data

Search for either root part number and open it:

- **900007-191 A.1**
- **900009-217 A.1**

Each is a 3-level assembly (root → children → grandchildren). Try the tree,
flattened-leaves, and statistics views; drill into a sub-assembly; and change
the **as-of date** to see history (some parts have superseded/"closed" records).

## Layout

```
interview/
├── docker-compose.yml      # postgres:17 + backend + frontend
├── backend/                # FastAPI app (copied as-is, see "Changes" below)
│   ├── Dockerfile
│   └── app/                # routers, services, schemas
├── frontend/               # Vite + React + TS SPA (SSO removed)
│   ├── Dockerfile          # builds, served by nginx on :3000
│   └── src/
└── db/initdb/              # auto-run by postgres on first boot, in order
    ├── 01_schema.sql       # tables (the "physicalid" schema the backend uses)
    └── 02_seed.sql         # anonymized data for two BOM trees
```

## About the seed data

Two real BOM trees were extracted, trimmed to the top two levels, and
**anonymized**: part numbers, descriptions, masses, costs, and IDs are
scrambled. **Preserved**: the tree structure, the SCD2 time intervals (so
time-travel and "closed" historical records still work), and categorical
attributes (source, mfgclass, maturity, design intent, product type) so the
filters and charts behave realistically. The generator is
`scripts/build_interview_seed.py` (one level up — a build-time tool, not part of
this deliverable).

## Local development

The backend mounts `./backend/app` and runs `uv run uvicorn --reload`, so backend edits
hot-reload. For frontend hot-reload, run it outside Docker against the
containerized backend:

```bash
cd frontend && npm install && npm run dev   # http://localhost:5174 (proxies /api → :8000)
```

---

## What I built

**Problem 1 — MFG Class Distribution chart**

Added a "MFG Class Distribution" bar chart to the dashboard, sitting alongside the existing Source chart. Each bar represents one `mfgclass` value; its height is the count of parts with that class. Parts with a blank class are shown as `(none)` rather than silently dropped. Clicking a bar filters the BOM table to only that class, exactly like the Source chart does. Holding Cmd/Ctrl while clicking adds to an existing filter selection.

**Problem 2 — Parent Assemblies / Where-Used**

Added a full-stack where-used feature:

- **Backend** — new `GET /bom/where-used` endpoint. It resolves the part number to its internal `physicalid`, then joins `bom_relationships` with `part_attributes` to find every parent assembly that references it as a child, as of the requested `check_time`. Both tables are filtered with the same SCD2 time-travel predicate (`>= valid_from AND < COALESCE(valid_to, '9999-12-31')`) used everywhere else in the codebase.
- **Frontend** — new `useParentAssemblies` hook (mirrors `useBomTree`) and a "Parent Assemblies (Where-Used)" table card on the dashboard. Each row shows the parent's part number, description, and how many of the current part it consumes. Clicking a parent's part number navigates straight to it via a small `handlePartNavigate` helper (see "Key decisions"); the same helper backs the Hierarchical BOM table, so drill-down and drill-up behave identically.

A top-level root part (one with no parents) shows a clean empty-state message rather than an error.

---

## Key decisions

**MFG Class chart data comes from the statistics endpoint, not a new endpoint.** The `parts[]` array returned by `/bom/statistics` already includes `mfgclass` on every part. Computing counts in a `useMemo` on the frontend avoids an extra round-trip and keeps the chart in sync with whatever filters are active.

**Where-used queries `bom_relationships` directly, not `bom_forest`.** `bom_forest` is a materialized recursive closure built top-down from root assemblies. It efficiently answers "what are all the descendants of X" but is not indexed for the inverse question. `bom_relationships` holds the raw parent→child edges and has an index on `child_physicalid`, which makes it the right table for "who uses X". The query is a single join rather than a recursive CTE, which keeps it fast.

**Empty string `mfgclass` is treated as `(none)`.** The seed data contains rows where `mfgclass` is an empty string rather than NULL. Grouping both cases under `(none)` surfaces them in the chart instead of silently excluding them, which matches the assignment requirement to represent all parts.

**Clicking a part loads it immediately (`handlePartNavigate`).** The existing `handleAssemblySelect` only *stages* a part into the search box — it sets the pending part but waits for an explicit Apply. That is the right behaviour for the search-suggestions dropdown, but the where-used requirement is that clicking a parent *loads* it. I added a small `handlePartNavigate` helper that selects the part and applies it in one step (committing the part, preserving the current as-of `check_time`, and triggering the statistics/tree/where-used refetch together). I wired it into both the where-used links and the Hierarchical BOM links so drilling up and drilling down feel the same, while leaving `handleAssemblySelect` for the search box where staging-then-Apply is intentional.

**Wiring the chart into click-to-filter (and a note on "compare mode").** The brief mentions wiring the new chart into both click-to-filter and a side-by-side "compare two revisions" mode. The MFG Class chart is fully wired into click-to-filter, reusing the same `toggleDimensionValue` mechanism as the sibling Source chart. Compare mode, however, is not present in this slice of the app: only dormant scaffolding remains (some `--src`/`--tgt` colour variables, a `compare-run-btn` style reused to style the Apply button, and the ability of `DataTable` to render `[source, target]` value pairs as pills), but there is no compare toggle, second-revision selector, or compare state in `DataChart` to wire into — much like SSO, it was stripped out of the take-home build. I therefore wired into the interaction mode that is actually live; see "What I would do with more time" for how I would build compare mode itself.

---

## What I would do with more time

- **Paginate the Where-Used table.** For heavily reused parts a single component could appear in dozens of assemblies; the table would benefit from pagination or virtual scrolling.
- **Multi-level where-used.** The current implementation returns only direct parents. A useful extension would be a recursive "where is this used all the way up to the root" view, similar to how `bom_forest` works top-down but in reverse.
- **Click-to-filter on MFG Class chart should update URL state.** Currently the dimension filters live only in React state. Deep-linking a filtered view would require encoding active filters in the URL hash.
- **Error boundaries.** If the where-used query throws for a specific part, it currently shows an inline error string. A proper React error boundary would prevent that from affecting the rest of the dashboard.
- **Restore compare-two-revisions mode.** The take-home slice has the leftover building blocks (compare colours and `DataTable`'s `[source, target]` pill rendering) but no way to enter compare mode. I would add a second-revision selector and a compare toggle, fetch both revisions, merge them into per-cell `[src, tgt]` pairs, and feed the existing pill renderer — at which point the MFG Class chart would show paired bars per class with no change to its data layer.
