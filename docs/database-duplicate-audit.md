# Database Duplicate Audit

Audit date: 2026-12-19 (database time)

## Summary

The database is approximately **360 MB** in total. One duplicate group was found:

| Table | Duplicate definition | Duplicate groups | Extra rows | Estimated duplicate row payload |
|---|---|---:|---:|---:|
| `public.solis_bms_telemetry` | Same `station_id` + `recorded_at` | 19,935 | 19,935 | **5,302 kB / 5.18 MiB** |

The duplicate payload is approximately **1.4% of the current database size**. The actual disk space recoverable may be somewhat higher or lower because PostgreSQL indexes, TOAST data, and table bloat are not included in the row-payload estimate.

## Table-by-table result

| Table | Rows checked | Duplicate rows | Result |
|---|---:|---:|---|
| `public.solis_telemetry` | 8,630 | 0 | No duplicates by `station_id, recorded_at` |
| `public.solis_bms_telemetry` | 195,407 | 19,935 | Duplicates found by `station_id, recorded_at` |
| `public.solis_battery_power_curve` | 290,326 | 0 | No duplicates by `station_id, curve_date, time_str` |
| `public.solis_inverter_day_curve` | 110,440 | 0 | No duplicates by `inverter_sn, curve_date, time_str` |
| `public.solis_daily_energy` | 1,216 | 0 | No duplicates by `station_id, energy_date` |

## Affected stations

The duplicate records are concentrated in these stations:

| Station ID | Rows belonging to duplicate keys |
|---|---:|
| `1298491919450797504` | 35,768 |
| `1298491919450740581` | 4,102 |

The affected duplicate records span **2026-10-04 through 2026-12-19**.

## Interpretation

The duplicate count above means rows beyond the first row for each identical `(station_id, recorded_at)` key. No rows were deleted or modified during this audit. The database already has a unique constraint on the main curve and daily-energy keys, but `solis_bms_telemetry` does not currently have a matching unique constraint.

Before cleanup, the duplicate rows should be reviewed and then removed using a transaction. A unique constraint or conflict-safe insert should be added afterward so the duplication cannot return.
