-- The tables people report from.

-- Customer history (slowly changing dimension, type 2): one row per version of a customer.
CREATE OR REPLACE TABLE work.dim_customer AS
WITH changes AS (
    SELECT *
    FROM work.clean_customers
    WINDOW w AS (PARTITION BY customer_id ORDER BY load_date)
    QUALIFY lag(load_date) OVER w IS NULL
         OR (name, email, city, country) IS DISTINCT FROM
            (lag(name) OVER w, lag(email) OVER w, lag(city) OVER w, lag(country) OVER w)
)
SELECT
    customer_id, name, email, city, country,
    -- The first version also covers orders placed before we first saw the customer.
    CASE WHEN row_number() OVER w = 1 THEN DATE '1900-01-01' ELSE load_date END AS valid_from,
    coalesce(lead(load_date) OVER w, DATE '9999-12-31')                         AS valid_to,
    lead(load_date) OVER w IS NULL                                              AS is_current
FROM changes
WINDOW w AS (PARTITION BY customer_id ORDER BY load_date);

CREATE OR REPLACE TABLE work.dim_product AS
SELECT * FROM work.clean_products;

-- One row per order, joined to the customer as they were on the order date.
CREATE OR REPLACE TABLE work.fact_orders AS
SELECT
    o.order_id,
    o.order_date,
    o.customer_id,
    c.country,
    o.product_id,
    o.quantity,
    o.unit_price,
    o.discount_pct,
    CAST(round(o.quantity * o.unit_price * (100 - o.discount_pct) * 0.01, 2) AS DECIMAL(14, 2)) AS amount,
    o.status
FROM work.clean_orders o
LEFT JOIN work.dim_customer c
    ON c.customer_id = o.customer_id
    AND o.order_date >= c.valid_from
    AND o.order_date < c.valid_to;

CREATE OR REPLACE TABLE work.daily_sales AS
SELECT order_date, country, count(*) AS orders, CAST(sum(amount) AS DECIMAL(18, 2)) AS revenue
FROM work.fact_orders
WHERE status <> 'cancelled'
GROUP BY order_date, country;
