import json
from pathlib import Path

import pandas as pd


FILES = [
    "5.1-5.6直播数据.xlsx",
    "0501（广告）.xlsx",
    "0502（广告）.xlsx",
    "0503（广告）.xlsx",
    "0504（广告）.xlsx",
    "0505（广告）.xlsx",
    "0506（广告）.xlsx",
]


def clean_value(value):
    if pd.isna(value):
        return None
    if isinstance(value, pd.Timestamp):
        return value.isoformat()
    if hasattr(value, "item"):
        try:
            value = value.item()
        except Exception:
            pass
    return value


def profile_dataframe(df):
    columns = []
    for col in df.columns:
        series = df[col]
        non_null = series.dropna()
        samples = [clean_value(v) for v in non_null.head(5).tolist()]
        columns.append(
            {
                "name": str(col),
                "dtype": str(series.dtype),
                "non_null_count": int(non_null.shape[0]),
                "samples": samples,
            }
        )
    return {
        "shape": [int(df.shape[0]), int(df.shape[1])],
        "columns": columns,
    }


def main():
    base = Path(".")
    results = []
    for filename in FILES:
        path = base / filename
        workbook = pd.ExcelFile(path)
        file_entry = {"file": filename, "sheets": []}
        for sheet_name in workbook.sheet_names:
            df = pd.read_excel(path, sheet_name=sheet_name)
            sheet_entry = {
                "sheet_name": sheet_name,
                "profile": profile_dataframe(df),
            }
            file_entry["sheets"].append(sheet_entry)
        results.append(file_entry)
    print(json.dumps(results, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
