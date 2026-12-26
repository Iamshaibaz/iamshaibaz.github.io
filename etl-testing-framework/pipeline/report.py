"""A one-page HTML report of the last run."""

from html import escape

STYLE = """
body{margin:0;background:#f4f6f6;color:#14181a;font:16px/1.5 system-ui,"Segoe UI",sans-serif}
header{background:#0b4a50;color:#fff;padding:32px max(4vw,20px)}header.bad{background:#b3261e}
main{padding:28px max(4vw,20px);display:grid;gap:28px;max-width:1100px}
h1{margin:0;font-size:34px;line-height:1.1}header p{margin:8px 0 0}h2{margin:0 0 12px;font-size:21px}
.flow{display:flex;gap:4px;height:58px}.flow div{border-radius:8px;padding:6px 12px;min-width:max-content;line-height:1.25;font-size:14px}
.flow b{display:block;font-size:19px}.loaded{background:#0b5d63;color:#fff}.replaced{background:#c5dcdd}.rejected{background:#f0b9b4}
table{width:100%;border-collapse:collapse;background:#fff;border-radius:12px;overflow:hidden}
th,td{text-align:left;padding:10px 16px;border-top:1px solid #d8dfe0}thead th{border:0;font-size:14px;color:#4c5659}
.p{color:#0b5d63}.w{color:#8a5a00}.f{color:#b3261e}.p,.w,.f{font-weight:700}
.two{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:28px}
"""


def _table(head, rows):
    cells = lambda tag, row: "".join(f"<{tag}>{c}</{tag}>" for c in row)
    return f"<table><thead><tr>{cells('th', head)}</tr></thead><tbody>" + "".join(
        f"<tr>{cells('td', r)}</tr>" for r in rows) + "</tbody></table>"


def write_report(con, result, path):
    def status(r):
        if r.passed:
            return '<span class="p">Passed</span>'
        return f'<span class="{"f" if r.blocks else "w"}">{"Failed" if r.blocks else "Warning"}</span>, {r.bad_rows} rows'

    c = result.counts
    newest = con.execute("SELECT max(load_date) FROM raw.orders").fetchone()[0]
    flow = "".join(f'<div class="{k}" style="flex:{c[k]}"><b>{c[k]}</b>{k}</div>'
                   for k in ("loaded", "replaced", "rejected") if c[k])
    reasons = con.execute("""SELECT reject_reason, count(*) FROM work.rejected_orders
                             GROUP BY 1 ORDER BY 2 DESC, 1""").fetchall()
    sales = con.execute("""SELECT country, sum(orders), sum(revenue) FROM work.daily_sales
                           GROUP BY 1 ORDER BY 3 DESC""").fetchall()
    passed = sum(r.passed for r in result.checks)
    title = "Published" if result.published else "Blocked: the old data is still in place"
    notes = "".join(f"<p>{escape(w)}</p>" for w in result.warnings)
    path.write_text(f"""<!DOCTYPE html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>Pipeline report {result.day}</title><style>{STYLE}</style>
<header class="{'' if result.published else 'bad'}"><h1>{title}</h1>
<p>Data up to {newest}. {passed} of {len(result.checks)} checks passed.</p></header>
<main><section><h2>Where all {c['source']} source orders went</h2><div class="flow">{flow}</div>{notes}</section>
<section><h2>Checks</h2>{_table(['Check', 'Type', 'Result'],
        [(escape(r.check.name), r.check.group, status(r)) for r in result.checks])}</section>
<div class="two"><section><h2>Why orders were rejected</h2>{_table(['Reason', 'Orders'],
        [(escape(a), b) for a, b in reasons])}</section>
<section><h2>Sales by country</h2>{_table(['Country', 'Orders', 'Revenue'],
        [(escape(a or 'missing'), b, f'{d:,.2f}') for a, b, d in sales])}</section></div></main></html>""",
                    encoding="utf-8")
