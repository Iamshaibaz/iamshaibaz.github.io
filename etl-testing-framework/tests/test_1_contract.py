"""Are the source files the shape we agreed? Checked before a single row is loaded."""

import pytest

from pipeline.contract import COLUMNS, ContractError
from tests.conftest import DAY1, DAY2, order


def test_a_missing_column_stops_the_run_and_loads_nothing(shop):
    shop.run(DAY1, [order()])
    shop.run(DAY2, [order("O2")])
    shop.write(DAY2, "orders", [order("O3")], columns=[c for c in COLUMNS["orders"] if c != "unit_price"])

    with pytest.raises(ContractError, match="missing column unit_price"):
        shop.run(DAY2)

    assert shop.query("SELECT order_id FROM mart.fact_orders ORDER BY 1") == [("O1",), ("O2",)]
    assert shop.query("SELECT count(*) FROM raw.orders") == [(2,)]


def test_a_new_column_is_ignored_with_a_warning(shop):
    shop.run(DAY1, [order()])
    shop.write(DAY1, "orders", [{**order(), "gift_note": "hi"}], columns=COLUMNS["orders"] + ["gift_note"])
    result = shop.run(DAY1)
    assert result.published
    assert result.warnings == ["orders.csv: new column 'gift_note' was ignored"]


def test_columns_in_a_different_order_still_load_correctly(shop):
    shop.run(DAY1, [order()])
    shop.write(DAY1, "orders", [order(quantity="3")], columns=COLUMNS["orders"][::-1])
    shop.run(DAY1)
    assert shop.query("SELECT order_id, quantity FROM mart.fact_orders") == [("O1", 3)]


def test_an_empty_or_missing_file_stops_the_run(shop):
    shop.run(DAY1, [order()])
    shop.write(DAY1, "orders", [])
    with pytest.raises(ContractError, match="no rows"):
        shop.run(DAY1)
    (shop.source / DAY1 / "orders.csv").unlink()
    with pytest.raises(ContractError, match="file not found"):
        shop.run(DAY1)
