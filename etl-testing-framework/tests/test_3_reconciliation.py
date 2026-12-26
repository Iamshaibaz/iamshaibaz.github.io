"""Does the target match the source? The sample files are counted again here in plain Python,

sharing no code with the pipeline, so a mistake in the SQL can't hide in the test as well.
"""

import csv
from collections import Counter
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

import pytest

from pipeline.run import connect, run_day

SOURCE = Path(__file__).resolve().parent.parent / "data" / "source"
BROKEN = {"-2", "2026-13-40", "C999", "", "free"}


@pytest.fixture(scope="module")
def loaded():
    con = connect()
    results = [run_day(con, folder) for folder in sorted(SOURCE.iterdir())]
    yield con, results
    con.close()


@pytest.fixture(scope="module")
def source():
    rows = [r for f in sorted(SOURCE.glob("*/orders.csv")) for r in csv.DictReader(open(f, newline="", encoding="utf-8"))]
    good = [r for r in rows if not BROKEN & {r[c] for c in ("order_id", "customer_id", "order_date", "quantity", "unit_price")}]
    latest = {}
    for r in good:
        if r["order_id"] not in latest or r["updated_at"] >= latest[r["order_id"]]["updated_at"]:
            latest[r["order_id"]] = r
    return rows, good, latest


def amount(r):
    exact = int(r["quantity"]) * Decimal(r["unit_price"]) * (100 - int(r["discount_pct"] or 0)) / 100
    return exact.quantize(Decimal("0.01"), ROUND_HALF_UP)


def test_every_day_was_published_with_no_failed_checks(loaded):
    _, results = loaded
    assert [r.published for r in results] == [True, True, True]
    assert all(c.passed for r in results for c in r.checks)


def test_row_counts_match(loaded, source):
    rows, good, latest = source
    assert loaded[1][-1].counts == {
        "source": len(rows), "loaded": len(latest), "replaced": len(good) - len(latest), "rejected": len(rows) - len(good)}


def test_every_order_has_the_same_amount_and_status(loaded, source):
    target = {i: (a, s) for i, a, s in loaded[0].execute("SELECT order_id, amount, status FROM mart.fact_orders").fetchall()}
    assert target == {i: (amount(r), r["status"].strip().lower()) for i, r in source[2].items()}


def test_daily_revenue_matches(loaded, source):
    expected = Counter()
    for r in source[2].values():
        if r["status"].strip().lower() != "cancelled":
            expected[r["order_date"]] += amount(r)
    target = loaded[0].execute("SELECT CAST(order_date AS VARCHAR), sum(revenue) FROM mart.daily_sales GROUP BY 1").fetchall()
    assert dict(target) == dict(expected)
