"""The agreed shape of each source file. Checked before anything is loaded."""

import csv

COLUMNS = {
    "customers": ["customer_id", "name", "email", "city", "country"],
    "products": ["product_id", "name", "category"],
    "orders": [
        "order_id", "customer_id", "product_id", "order_date",
        "quantity", "unit_price", "discount_pct", "status", "updated_at",
    ],
}


class ContractError(Exception):
    """A source file is missing, empty or has lost a column."""


def check_file(path, table):
    """Stop on a missing file, a missing column or no rows. Return any new columns as warnings."""
    if not path.exists():
        raise ContractError(f"{path.name}: file not found in {path.parent}")
    with open(path, newline="", encoding="utf-8") as f:
        rows = csv.reader(f)
        header = next(rows, [])
        has_rows = next(rows, None) is not None
    missing = [c for c in COLUMNS[table] if c not in header]
    if missing:
        raise ContractError(f"{path.name}: missing column {', '.join(missing)}")
    if not has_rows:
        raise ContractError(f"{path.name}: no rows")
    return [f"{path.name}: new column '{c}' was ignored" for c in header if c not in COLUMNS[table]]
