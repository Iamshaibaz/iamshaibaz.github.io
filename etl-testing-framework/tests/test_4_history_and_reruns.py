"""What happens over several days: customers move, orders change, files arrive late or twice."""

from tests.conftest import DAY1, DAY2, DAY3, customer, order

INDIA, DUBAI = customer(), customer(city="Dubai", country="AE")
SNAPSHOT = """SELECT * FROM mart.{} ORDER BY ALL"""


def sales(shop):
    return shop.query("SELECT CAST(order_date AS VARCHAR), country, orders, CAST(revenue AS DOUBLE) FROM mart.daily_sales ORDER BY ALL")


def test_a_move_starts_a_new_version_and_old_sales_stay_put(shop):
    shop.run(DAY1, [order("O1")], [INDIA])
    shop.run(DAY2, [order("O2", order_date=DAY2)], [DUBAI])
    assert shop.query("SELECT country, CAST(valid_to AS VARCHAR), is_current FROM mart.dim_customer ORDER BY valid_from") == [
        ("IN", DAY2, False), ("AE", "9999-12-31", True)]
    assert sales(shop) == [(DAY1, "IN", 1, 20.0), (DAY2, "AE", 1, 20.0)]


def test_no_change_means_no_new_version(shop):
    for day in (DAY1, DAY2, DAY3):
        shop.run(day, [order(day)], [INDIA])
    assert shop.query("SELECT count(*) FROM mart.dim_customer") == [(1,)]


def test_a_customer_who_moves_back_has_three_versions(shop):
    for day, who in ((DAY1, INDIA), (DAY2, DUBAI), (DAY3, INDIA)):
        shop.run(day, [order(day)], [who])
    assert shop.query("SELECT country FROM mart.dim_customer ORDER BY valid_from") == [("IN",), ("AE",), ("IN",)]


def test_a_late_order_counts_on_its_own_date_and_country(shop):
    shop.run(DAY1, [order("O1")], [INDIA])
    shop.run(DAY2, [order("O2", order_date=DAY2), order("LATE", order_date=DAY1)], [DUBAI])
    assert sales(shop) == [(DAY1, "IN", 2, 40.0), (DAY2, "AE", 1, 20.0)]


def test_a_cancelled_order_leaves_sales_but_not_the_orders_table(shop):
    shop.run(DAY1, [order("O1"), order("O2")])
    shop.run(DAY2, [order("O2", status="cancelled", updated_at=f"{DAY2} 09:00:00")])
    assert sales(shop) == [(DAY1, "IN", 1, 20.0)]
    assert shop.query("SELECT status FROM mart.fact_orders ORDER BY order_id") == [("placed",), ("cancelled",)]


def test_an_old_update_arriving_late_does_not_win(shop):
    shop.run(DAY1, [order(quantity="5", updated_at=f"{DAY1} 18:00:00")])
    shop.run(DAY2, [order(quantity="1", updated_at=f"{DAY1} 08:00:00")])
    assert shop.query("SELECT quantity FROM mart.fact_orders") == [(5,)]


def test_running_a_day_again_changes_nothing(shop):
    tables = ["dim_customer", "dim_product", "fact_orders", "daily_sales", "rejected_orders"]
    shop.run(DAY1, [order("O1"), order("O1"), order("BAD", quantity="0")], [INDIA])
    shop.run(DAY2, [order("O2", order_date=DAY2)], [DUBAI])
    before = [shop.query(SNAPSHOT.format(t)) for t in tables]
    shop.run(DAY1)
    shop.run(DAY2)
    assert [shop.query(SNAPSHOT.format(t)) for t in tables] == before


def test_a_corrected_file_replaces_the_wrong_one(shop):
    shop.run(DAY1, [order("O1"), order("OOPS")])
    shop.run(DAY1, [order("O1")])
    assert shop.query("SELECT order_id FROM mart.fact_orders") == [("O1",)]
