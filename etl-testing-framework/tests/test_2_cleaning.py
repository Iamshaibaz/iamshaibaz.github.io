"""Does each cleaning rule do what it says? One rule, one row."""

import pytest

from tests.conftest import DAY1, order


@pytest.mark.parametrize("changes, reason", [
    ({"order_id": " "}, "no order id"),
    ({"order_date": "2026-13-40"}, "bad date"),
    ({"order_date": ""}, "bad date"),
    ({"order_date": "2026-01-06"}, "date in the future"),
    ({"quantity": "0"}, "bad quantity"),
    ({"quantity": "-2"}, "bad quantity"),
    ({"quantity": "1.5"}, "bad quantity"),
    ({"quantity": ""}, "bad quantity"),
    ({"unit_price": "free"}, "bad price"),
    ({"unit_price": "-1"}, "bad price"),
    ({"discount_pct": "101"}, "bad discount"),
    ({"discount_pct": "ten"}, "bad discount"),
    ({"status": "lost"}, "unknown status"),
    ({"status": ""}, "unknown status"),
    ({"updated_at": "yesterday"}, "bad update time"),
    ({"customer_id": "C999"}, "unknown customer"),
    ({"customer_id": ""}, "unknown customer"),
    ({"product_id": "P999"}, "unknown product"),
])
def test_a_broken_order_is_rejected_with_its_reason(shop, changes, reason):
    shop.run(DAY1, [order("GOOD"), order(**{"order_id": "BAD", **changes})])
    assert shop.query("SELECT reject_reason FROM mart.rejected_orders") == [(reason,)]
    assert shop.query("SELECT order_id FROM mart.fact_orders") == [("GOOD",)]


@pytest.mark.parametrize("changes, column, expected", [
    ({"status": " Shipped "}, "status", "shipped"),
    ({"discount_pct": ""}, "discount_pct", 0),
    ({"customer_id": " C1 "}, "customer_id", "C1"),
    ({"unit_price": "0"}, "CAST(amount AS DOUBLE)", 0.0),
])
def test_an_untidy_order_is_tidied_not_rejected(shop, changes, column, expected):
    shop.run(DAY1, [order(**changes)])
    assert shop.query(f"SELECT {column} FROM mart.fact_orders") == [(expected,)]


@pytest.mark.parametrize("quantity, price, discount, amount", [
    ("2", "10.00", "0", "20.00"),
    ("3", "9.99", "10", "26.97"),    # 26.973 rounds down
    ("1", "0.10", "5", "0.10"),      # 0.095 rounds up
    ("1", "50.00", "100", "0.00"),
])
def test_the_amount_is_exact_to_the_cent(shop, quantity, price, discount, amount):
    shop.run(DAY1, [order(quantity=quantity, unit_price=price, discount_pct=discount)])
    assert str(shop.query("SELECT amount FROM mart.fact_orders")[0][0]) == amount
