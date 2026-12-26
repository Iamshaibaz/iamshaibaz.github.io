"""Load the shop's daily files, build the reporting tables, and publish them only if the checks pass.

    python -m pipeline.run                  start fresh and load every day in data/source, oldest first
    python -m pipeline.run --day 2026-01-06 one day (safe to run again)
"""

import argparse
import sys
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

import duckdb

from pipeline.checks import run_checks
from pipeline.contract import COLUMNS, ContractError, check_file
from pipeline.report import write_report

ROOT = Path(__file__).resolve().parent.parent
SQL_DIR = Path(__file__).parent / "sql"
PUBLISHED = ["dim_customer", "dim_product", "fact_orders", "daily_sales", "rejected_orders"]


@dataclass
class RunResult:
    day: str
    published: bool
    checks: list
    counts: dict
    warnings: list = field(default_factory=list)


def connect(path=":memory:"):
    con = duckdb.connect(str(path))
    for schema in ("raw", "work", "mart"):
        con.execute(f"CREATE SCHEMA IF NOT EXISTS {schema}")
    for table, columns in COLUMNS.items():
        text_columns = ", ".join(f"{c} VARCHAR" for c in columns)
        con.execute(f"CREATE TABLE IF NOT EXISTS raw.{table} (load_date DATE, row_no INTEGER, {text_columns})")
    return con


def load_raw(con, folder, day):
    """Keep the files exactly as they arrived. Loading a day again replaces that day, so nothing doubles."""
    warnings = [w for t in COLUMNS for w in check_file(folder / f"{t}.csv", t)]
    con.execute("BEGIN")
    try:
        for table, columns in COLUMNS.items():
            names = ", ".join(columns)
            con.execute(f"DELETE FROM raw.{table} WHERE load_date = ?", [day])
            con.execute(
                f"""INSERT INTO raw.{table}
                    SELECT CAST(? AS DATE), row_number() OVER (), {names}
                    FROM read_csv(?, header = true, all_varchar = true, nullstr = '')""",
                [day, str(folder / f"{table}.csv")],
            )
        con.execute("COMMIT")
    except Exception:
        con.execute("ROLLBACK")
        raise
    return warnings


def transform(con, sql_dir=SQL_DIR):
    """Rebuild the work tables from raw. A full rebuild keeps late and repeated files simple."""
    for path in sorted(Path(sql_dir).glob("*.sql")):
        con.execute(path.read_text(encoding="utf-8"))


def publish(con):
    """Swap in all the reporting tables together, so nobody sees half an update."""
    con.execute("BEGIN")
    try:
        for table in PUBLISHED:
            con.execute(f"CREATE OR REPLACE TABLE mart.{table} AS SELECT * FROM work.{table}")
        con.execute("COMMIT")
    except Exception:
        con.execute("ROLLBACK")
        raise


def run_day(con, folder, sql_dir=SQL_DIR):
    folder = Path(folder)
    day = date.fromisoformat(folder.name).isoformat()
    warnings = load_raw(con, folder, day)
    transform(con, sql_dir)
    checks = run_checks(con)
    ok = not any(r.blocks for r in checks)
    if ok:
        publish(con)
    count = lambda table: con.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
    counts = {
        "source": count("raw.orders"),
        "loaded": count("work.fact_orders"),
        "replaced": count("work.superseded_orders"),
        "rejected": count("work.rejected_orders"),
    }
    return RunResult(day, ok, checks, counts, warnings)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Run the shop pipeline")
    parser.add_argument("--source", type=Path, default=ROOT / "data" / "source")
    parser.add_argument("--output", type=Path, default=ROOT / "output")
    parser.add_argument("--day", help="one folder name, such as 2026-01-06")
    args = parser.parse_args(argv)

    folders = [args.source / args.day] if args.day else sorted(p for p in args.source.iterdir() if p.is_dir())
    args.output.mkdir(parents=True, exist_ok=True)
    database = args.output / "shop.duckdb"
    if not args.day:
        database.unlink(missing_ok=True)
    con = connect(database)
    try:
        for folder in folders:
            try:
                result = run_day(con, folder)
            except ContractError as error:
                print(f"{folder.name}  STOPPED    {error}")
                return 1
            c = result.counts
            print(f"{result.day}  {'PUBLISHED' if result.published else 'BLOCKED  '}  "
                  f"{c['source']} orders read: {c['loaded']} loaded, {c['replaced']} replaced, {c['rejected']} rejected")
            for r in result.checks:
                if not r.passed:
                    print(f"            {r.check.severity}  {r.check.name} ({r.bad_rows})")
            for w in result.warnings:
                print(f"            WARN  {w}")
            write_report(con, result, args.output / "report.html")
            if not result.published:
                return 1
    finally:
        con.close()
    print(f"Report: {args.output / 'report.html'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
