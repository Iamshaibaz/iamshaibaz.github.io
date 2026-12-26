"""Create the sample files in data/source. Same seed, same files. All people and orders are made up."""

import csv
import random
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data" / "source"
DAYS = ["2026-01-05", "2026-01-06", "2026-01-07"]
CITIES = [("Hyderabad", "IN"), ("Bengaluru", "IN"), ("Mumbai", "IN"), ("Dubai", "AE"), ("London", "GB"), ("Berlin", "DE")]
FIRST = "Aarav Diya Kabir Meera Rohan Sana Omar Layla Emma Jack Lena Felix Priya Arjun Zara Noah".split()
LAST = "Rao Khan Mehta Iyer Haddad Smith Brown Weber Fischer Nair".split()
PRODUCTS = [("Trail shoes", "Footwear", 89.90), ("Running socks", "Footwear", 9.50), ("Rain jacket", "Clothing", 120.00),
            ("Wool hat", "Clothing", 18.75), ("Day pack", "Bags", 64.00), ("Duffel bag", "Bags", 79.99),
            ("Water bottle", "Gear", 14.25), ("Head torch", "Gear", 32.40), ("Camp mug", "Gear", 11.10), ("Tent", "Gear", 249.00)]


def write(day, table, rows):
    folder = OUT / day
    folder.mkdir(parents=True, exist_ok=True)
    with open(folder / f"{table}.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, rows[0].keys(), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def main():
    rnd = random.Random(7)
    customers = []
    for i in range(1, 41):
        first, last = rnd.choice(FIRST), rnd.choice(LAST)
        city, country = rnd.choice(CITIES)
        customers.append(dict(customer_id=f"C{i:03}", name=f"{first} {last}", email=f"{first}.{last}{i}@example.com".lower(),
                              city=city, country=country))
    customers[2].update(city="Hyderabad", country="IN")
    products = [dict(product_id=f"P{i:02}", name=n, category=c) for i, (n, c, _) in enumerate(PRODUCTS, 1)]

    number, earlier = 1000, []
    for d, day in enumerate(DAYS):
        if d == 1:
            customers[2].update(city="Dubai", country="AE")       # moves country
            customers[7].update(email="new.address@example.com")  # changes email only
        if d == 2:
            customers[2].update(city="London", country="GB")      # moves again
        orders = []
        for _ in range(100):
            number += 1
            p = rnd.randrange(len(PRODUCTS))
            orders.append(dict(order_id=f"O{number}", customer_id=rnd.choice(customers)["customer_id"], product_id=f"P{p + 1:02}",
                               order_date=day, quantity=rnd.randint(1, 4), unit_price=f"{PRODUCTS[p][2]:.2f}",
                               discount_pct=rnd.choice([0, 0, 0, 5, 10, 15]), status=rnd.choice(["placed", "shipped"]),
                               updated_at=f"{day} {rnd.randint(8, 20):02}:{rnd.randint(0, 59):02}:00"))
        good = [dict(o) for o in orders]
        # Untidy but usable: must be cleaned, not rejected.
        orders[3]["status"] = " Shipped "
        orders[4]["discount_pct"] = ""
        orders.append(dict(orders[10]))                                             # sent twice
        for o in rnd.sample(earlier, 4) if earlier else []:                         # cancelled a day later
            orders.append({**o, "status": "cancelled", "updated_at": f"{day} 09:00:00"})
        if d == 2:                                                                  # arrives two days late
            orders.append({**good[0], "order_id": "O9001", "order_date": DAYS[0], "customer_id": "C003"})
        # Broken: must be rejected, with a reason.
        orders[20]["quantity"] = "-2"
        orders[21]["order_date"] = "2026-13-40"
        orders[22]["customer_id"] = "C999"
        if d:
            orders[23]["order_id"] = ""
            orders[24]["unit_price"] = "free"
        earlier += good[30:]
        write(day, "customers", customers)
        write(day, "products", products)
        write(day, "orders", orders)


if __name__ == "__main__":
    main()
