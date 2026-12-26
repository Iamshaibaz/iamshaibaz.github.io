"""The quality gate. Each check is a query that returns the rows that break a rule.

FAIL stops the new data from being published. WARN lets it through and says so in the report.
"""

from dataclasses import dataclass

FAIL, WARN = "FAIL", "WARN"


@dataclass(frozen=True)
class Check:
    name: str
    group: str
    severity: str
    sql: str


@dataclass(frozen=True)
class Result:
    check: Check
    bad_rows: int

    @property
    def passed(self):
        return self.bad_rows == 0

    @property
    def blocks(self):
        return not self.passed and self.check.severity == FAIL


CHECKS = [
    # Does the target match the source?
    Check("Every source order is accounted for", "Reconciliation", FAIL, """
        SELECT 1 WHERE (SELECT count(*) FROM raw.orders) <>
            (SELECT count(*) FROM work.fact_orders)
          + (SELECT count(*) FROM work.rejected_orders)
          + (SELECT count(*) FROM work.superseded_orders)"""),
    Check("Order amounts match a recount from the raw files", "Reconciliation", FAIL, """
        WITH latest AS (
            SELECT trim(r.order_id) AS order_id,
                   round(CAST(r.quantity AS INTEGER) * CAST(r.unit_price AS DECIMAL(10, 2))
                       * (100 - CAST(coalesce(nullif(trim(r.discount_pct), ''), '0') AS INTEGER)) * 0.01, 2) AS amount
            FROM raw.orders r
            ANTI JOIN work.rejected_orders x ON x.load_date = r.load_date AND x.row_no = r.row_no
            QUALIFY row_number() OVER (PARTITION BY trim(r.order_id)
                                       ORDER BY CAST(r.updated_at AS TIMESTAMP) DESC, r.load_date DESC, r.row_no DESC) = 1)
        SELECT order_id FROM work.fact_orders f FULL JOIN latest l USING (order_id)
        WHERE f.amount IS DISTINCT FROM l.amount"""),
    Check("Daily sales add up to the orders behind them", "Reconciliation", FAIL, """
        SELECT 1 WHERE (SELECT coalesce(sum(revenue), 0) FROM work.daily_sales) <>
            (SELECT coalesce(sum(amount), 0) FROM work.fact_orders WHERE status <> 'cancelled')"""),
    # Are the rows themselves sound?
    Check("Each order appears once", "Data quality", FAIL, """
        SELECT order_id FROM work.fact_orders GROUP BY order_id HAVING count(*) > 1"""),
    Check("No order is missing a required value", "Data quality", FAIL, """
        SELECT order_id FROM work.fact_orders
        WHERE order_id IS NULL OR order_date IS NULL OR country IS NULL OR amount IS NULL"""),
    Check("Every order has a known product", "Data quality", FAIL, """
        SELECT order_id FROM work.fact_orders ANTI JOIN work.dim_product USING (product_id)"""),
    # Is the customer history right?
    Check("Each customer has one current version", "History", FAIL, """
        SELECT customer_id FROM work.dim_customer GROUP BY customer_id
        HAVING count(*) FILTER (WHERE is_current) <> 1"""),
    Check("Customer versions never overlap or leave a gap", "History", FAIL, """
        SELECT customer_id FROM (
            SELECT customer_id, valid_from,
                   lag(valid_to) OVER (PARTITION BY customer_id ORDER BY valid_from) AS previous_end
            FROM work.dim_customer)
        WHERE previous_end IS NOT NULL AND previous_end <> valid_from"""),
    Check("Orders use the customer's country on the order date", "History", FAIL, """
        SELECT f.order_id FROM work.fact_orders f
        WHERE f.country IS DISTINCT FROM (
            SELECT arg_max(d.country, d.valid_from) FROM work.dim_customer d
            WHERE d.customer_id = f.customer_id AND d.valid_from <= f.order_date)"""),
    # Is anything odd, but not wrong?
    Check("Fewer than 5% of orders are rejected", "Watch", WARN, """
        SELECT * FROM work.rejected_orders
        WHERE (SELECT count(*) FROM work.rejected_orders) >= 0.05 * (SELECT count(*) FROM raw.orders)"""),
    Check("The latest file contains orders from that day", "Watch", WARN, """
        SELECT 1 WHERE (SELECT max(order_date) FROM work.fact_orders)
            IS DISTINCT FROM (SELECT max(load_date) FROM raw.orders)"""),
]


def run_checks(con):
    return [Result(c, con.execute(f"SELECT count(*) FROM ({c.sql})").fetchone()[0]) for c in CHECKS]
