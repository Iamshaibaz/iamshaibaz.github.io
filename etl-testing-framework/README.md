# ETL testing framework

A small data pipeline with a quality gate, and the tests that prove both work. New data is only published if every important check passes. If one fails, yesterday's good data stays in place.

![The pipeline report: 312 source orders, of which 288 were loaded, 11 replaced and 13 rejected, with all 11 checks passed](docs/report.png)

## Run it

You need Python 3.10 or newer. There is no database to install.

From this folder:

```bash
pip install -r requirements.txt
python -m pipeline.run     # load three days of sample files
python -m pytest           # run the tests
```

Then open `output/report.html`.

## What the pipeline does

An online shop sends three files a day: customers, products and orders. Some rows are messy on purpose.

```mermaid
flowchart LR
    F[Daily CSV files] --> C{File shape<br>as agreed?}
    C -- no --> S[Stop]
    C -- yes --> R[raw<br>exactly as received]
    R --> W[work<br>clean, reject, build tables]
    W --> G{Quality gate<br>11 checks}
    G -- pass --> M[mart<br>published tables]
    G -- fail --> K[Keep the old data]
```

- **raw** keeps the files untouched. Loading a day again replaces that day, so nothing is counted twice.
- **work** tidies the rows, rejects broken ones with a reason, and builds the reporting tables.
- **mart** is what people report from: orders, daily sales, products, and customers with their history.

## What is tested

| Question | Where | Examples |
|:--|:--|:--|
| Are the files the right shape? | [test_1_contract.py](tests/test_1_contract.py) | A column goes missing, a new one appears, the file is empty |
| Does each cleaning rule work? | [test_2_cleaning.py](tests/test_2_cleaning.py) | 18 kinds of broken order, each rejected with its reason |
| Does the target match the source? | [test_3_reconciliation.py](tests/test_3_reconciliation.py) | Every order and amount recounted in plain Python, sharing no code with the SQL |
| Is it right over several days? | [test_4_history_and_reruns.py](tests/test_4_history_and_reruns.py) | A customer moves country, an order arrives late, a day is run twice |
| Would the gate catch a real bug? | [test_5_gate.py](tests/test_5_gate.py) | Eight bugs planted in the SQL, each of which must be blocked |

The last one matters most. A check that has never failed might not be checking anything.

## The quality gate

The [11 checks](pipeline/checks.py) run on every load, not only in tests. Each is a query that returns the rows breaking a rule.

- **FAIL** checks block publishing. Examples: every source order is accounted for, amounts match a recount from the raw files, customer versions never overlap.
- **WARN** checks publish but show up in the report. Example: 5% or more of orders were rejected.

## Good to know

- The sample data is made up. `python tools/make_data.py` recreates it.
- The work tables are rebuilt in full on each run. That keeps late and corrected files simple, and suits small data. Larger data would need incremental loads.
- If a day is blocked, fix the file or the SQL and run that day again.
- Built with Python, SQL, [DuckDB](https://duckdb.org) and pytest. [How this maps to Palantir Foundry](docs/foundry.md).
