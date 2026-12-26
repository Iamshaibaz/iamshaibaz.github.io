"""Do the checks really catch bugs? Plant one in the pipeline and see.

Each test breaks the SQL the way a real mistake would. The gate must fail the right check
and leave yesterday's published data alone.
"""

import pytest

from tests.conftest import DAY1, DAY2, customer, order

CLEAN, MARTS = "1_clean.sql", "2_marts.sql"

BUGS = {
    "duplicates are no longer removed": (
        CLEAN, "ORDER BY updated_at DESC, load_date DESC, row_no DESC) = 1", "ORDER BY updated_at DESC, load_date DESC, row_no DESC) >= 1",
        "Each order appears once"),
    "the oldest version of an order wins": (
        CLEAN, "ORDER BY updated_at DESC, load_date DESC, row_no DESC", "ORDER BY updated_at, load_date, row_no",
        "Order amounts match a recount from the raw files"),
    "the discount is forgotten": (
        MARTS, "(100 - o.discount_pct) * 0.01", "1",
        "Order amounts match a recount from the raw files"),
    "the join ignores customer history": (
        MARTS, "    AND o.order_date >= c.valid_from\n    AND o.order_date < c.valid_to", "",
        "Each order appears once"),
    "the join uses today's country for old orders": (
        MARTS, "    AND o.order_date >= c.valid_from\n    AND o.order_date < c.valid_to", "    AND c.is_current",
        "Orders use the customer's country on the order date"),
    "orders are dropped without a trace": (
        MARTS, "    AND o.order_date < c.valid_to;", "    AND o.order_date < c.valid_to\nWHERE o.quantity < 5;",
        "Every source order is accounted for"),
    "cancelled orders count as sales": (
        MARTS, "WHERE status <> 'cancelled'\n", "",
        "Daily sales add up to the orders behind them"),
    "customer versions overlap": (
        MARTS, "coalesce(lead(load_date) OVER w, DATE '9999-12-31') ", "DATE '9999-12-31' ",
        "Customer versions never overlap or leave a gap"),
}


@pytest.mark.parametrize("bug", BUGS)
def test_a_planted_bug_is_blocked(shop, bug):
    file, old, new, expected_check = BUGS[bug]
    shop.run(DAY1, [order("O1", quantity="1")], [customer()])
    before = shop.query("SELECT * FROM mart.fact_orders")

    shop.plant_bug(file, old, new)
    result = shop.run(DAY2, [
        order("O1", quantity="2", updated_at=f"{DAY2} 09:00:00"),                          # an update
        order("O2", quantity="5", discount_pct="10"),                                      # a discount
        order("O3", status="cancelled"),                                                   # a cancellation
        order("O4", order_date=DAY2),
    ], [customer(city="Dubai", country="AE")])                                             # a move

    assert not result.published
    assert expected_check in [r.check.name for r in result.checks if r.blocks]
    assert shop.query("SELECT * FROM mart.fact_orders") == before


def test_the_same_day_without_a_bug_is_published(shop):
    shop.run(DAY1, [order("O1", quantity="1")], [customer()])
    result = shop.run(DAY2, [
        order("O1", quantity="2", updated_at=f"{DAY2} 09:00:00"), order("O2", quantity="5", discount_pct="10"),
        order("O3", status="cancelled"), order("O4", order_date=DAY2)], [customer(city="Dubai", country="AE")])
    assert result.published
    assert all(r.passed for r in result.checks)


def test_a_warning_is_reported_but_does_not_block(shop):
    result = shop.run(DAY1, [order("O1"), order("BAD", quantity="0")])
    assert result.published
    assert [r.check.name for r in result.checks if not r.passed] == ["Fewer than 5% of orders are rejected"]
