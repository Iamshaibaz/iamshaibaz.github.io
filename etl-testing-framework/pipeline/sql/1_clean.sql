-- Turn raw text into typed, tidy rows. Nothing is dropped in silence:
-- every raw order ends up in clean_orders, rejected_orders or superseded_orders.

CREATE OR REPLACE TABLE work.clean_customers AS
SELECT
    load_date,
    trim(customer_id)       AS customer_id,
    trim(name)              AS name,
    lower(trim(email))      AS email,
    trim(city)              AS city,
    upper(trim(country))    AS country
FROM raw.customers
WHERE trim(customer_id) <> ''
QUALIFY row_number() OVER (PARTITION BY load_date, trim(customer_id) ORDER BY row_no DESC) = 1;

CREATE OR REPLACE TABLE work.clean_products AS
SELECT trim(product_id) AS product_id, trim(name) AS name, trim(category) AS category
FROM raw.products
WHERE trim(product_id) <> ''
QUALIFY row_number() OVER (PARTITION BY trim(product_id) ORDER BY load_date DESC, row_no DESC) = 1;

CREATE OR REPLACE TABLE work.checked_orders AS
WITH typed AS (
    SELECT
        load_date,
        row_no,
        nullif(trim(order_id), '')                    AS order_id,
        trim(customer_id)                             AS customer_id,
        trim(product_id)                              AS product_id,
        try_cast(order_date AS DATE)                  AS order_date,
        -- Whole numbers only: a plain cast would quietly round 1.5 up to 2.
        CASE WHEN regexp_full_match(trim(quantity), '-?[0-9]+') THEN try_cast(quantity AS INTEGER) END AS quantity,
        try_cast(unit_price AS DECIMAL(10, 2))        AS unit_price,
        -- Blank means no discount. Anything else that isn't a number is an error.
        try_cast(coalesce(nullif(trim(discount_pct), ''), '0') AS INTEGER) AS discount_pct,
        lower(trim(status))                           AS status,
        try_cast(updated_at AS TIMESTAMP)             AS updated_at
    FROM raw.orders
)
SELECT
    t.*,
    CASE
        WHEN order_id IS NULL                                     THEN 'no order id'
        WHEN order_date IS NULL                                   THEN 'bad date'
        WHEN order_date > load_date                               THEN 'date in the future'
        WHEN quantity IS NULL OR quantity <= 0                    THEN 'bad quantity'
        WHEN unit_price IS NULL OR unit_price < 0                 THEN 'bad price'
        WHEN discount_pct IS NULL OR discount_pct NOT BETWEEN 0 AND 100 THEN 'bad discount'
        WHEN status IS NULL OR status NOT IN ('placed', 'shipped', 'cancelled') THEN 'unknown status'
        WHEN updated_at IS NULL                                   THEN 'bad update time'
        WHEN customer_id IS NULL OR customer_id NOT IN (SELECT customer_id FROM work.clean_customers) THEN 'unknown customer'
        WHEN product_id IS NULL OR product_id NOT IN (SELECT product_id FROM work.clean_products) THEN 'unknown product'
    END AS reject_reason
FROM typed t;

CREATE OR REPLACE TABLE work.rejected_orders AS
SELECT * FROM work.checked_orders WHERE reject_reason IS NOT NULL;

-- The same order can arrive again, repeated or updated. The latest version wins.
CREATE OR REPLACE TABLE work.clean_orders AS
SELECT * EXCLUDE (reject_reason)
FROM work.checked_orders
WHERE reject_reason IS NULL
QUALIFY row_number() OVER (PARTITION BY order_id ORDER BY updated_at DESC, load_date DESC, row_no DESC) = 1;

CREATE OR REPLACE TABLE work.superseded_orders AS
SELECT c.* EXCLUDE (reject_reason)
FROM work.checked_orders c
ANTI JOIN work.clean_orders k ON c.load_date = k.load_date AND c.row_no = k.row_no
WHERE c.reject_reason IS NULL;
