# How this maps to Palantir Foundry

This project runs on a laptop and has not been deployed to Foundry. The ideas carry over directly:

| Here | In Foundry |
|:--|:--|
| `raw`, `work` and `mart` tables | Raw, clean and output datasets |
| The SQL files in `pipeline/sql` | Transforms, in code or in Pipeline Builder |
| The checks in `pipeline/checks.py` | Data expectations on a transform's inputs or outputs |
| `FAIL` blocks publishing | `on_error='FAIL'` stops the build |
| `WARN` publishes and reports | `on_error='WARN'` lets the build continue, and Data Health handles the warning |
| `output/report.html` | Data Health |

The check "Each order appears once" would look like this in a Foundry Python transform:

```python
from transforms.api import transform_df, Input, Output, Check
from transforms import expectations as E


@transform_df(
    Output(
        "/shop/mart/fact_orders",
        checks=Check(E.primary_key("order_id"), "Each order appears once", on_error="FAIL"),
    ),
    orders=Input("/shop/work/clean_orders"),
)
def compute(orders):
    return orders
```

One difference to remember: Foundry runs expectations on the full dataset, even when the build is incremental.

Palantir's documentation: [getting started with data expectations](https://palantir.com/docs/foundry/transforms-python/data-expectations-getting-started/) and [defining them](https://palantir.com/docs/foundry/maintaining-pipelines/define-data-expectations/).
