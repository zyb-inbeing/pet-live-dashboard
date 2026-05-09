import json
from pathlib import Path

import pandas as pd


BASE = Path(".")


def parse_money(value):
    if pd.isna(value):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip()
    if not text:
        return None
    for token in ["₱", ",", "$", "%"]:
        text = text.replace(token, "")
    try:
        return float(text)
    except ValueError:
        return None


def analyze_live():
    raw = pd.read_excel(BASE / "5.1-5.6直播数据.xlsx", header=None)
    metrics = raw.iloc[0].tolist()
    data_rows = raw.iloc[1:].reset_index(drop=True)
    columns = ["直播间名称"] + metrics[1:]
    data_rows.columns = columns
    data_rows = data_rows.rename(columns={"直播间名称": "日期或分组"})
    data_rows["日期或分组"] = data_rows["日期或分组"].astype(str)
    valid_rows = data_rows[data_rows["日期或分组"].str.match(r"^\d{4}-\d{2}-\d{2}$", na=False)].copy()
    live_date_cols = [c for c in valid_rows.columns if c not in ["日期或分组"]]
    summaries = []
    for _, row in valid_rows.iterrows():
        item = {"date": row["日期或分组"]}
        for col in live_date_cols:
            item[col] = row[col]
        summaries.append(item)
    return {
        "raw_shape": [int(raw.shape[0]), int(raw.shape[1])],
        "normalized_columns": live_date_cols,
        "daily_rows": summaries,
    }


def analyze_ad_file(filename):
    df = pd.read_excel(BASE / filename)
    time_posted = pd.to_datetime(df["Time posted"], errors="coerce")
    df = df.assign(time_posted=time_posted, post_date=time_posted.dt.date.astype("string"))
    sums = {}
    for col in [
        "LIVE ads impressions",
        "Cost",
        "LIVE ads clicks",
        "SKU orders",
        "Gross revenue",
        "Video views",
        "LIVE views",
        "LIVE follows",
        "LIVE product clicks",
    ]:
        sums[col] = float(df[col].fillna(0).sum())
    by_post_date = (
        df.groupby("post_date", dropna=False)
        .agg(
            rows=("Video ID", "count"),
            cost=("Cost", "sum"),
            impressions=("LIVE ads impressions", "sum"),
            clicks=("LIVE ads clicks", "sum"),
            revenue=("Gross revenue", "sum"),
            live_views=("LIVE views", "sum"),
        )
        .reset_index()
    )
    return {
        "file": filename,
        "rows": int(df.shape[0]),
        "time_posted_non_null": int(df["time_posted"].notna().sum()),
        "time_posted_min": None if df["time_posted"].dropna().empty else df["time_posted"].dropna().min().isoformat(),
        "time_posted_max": None if df["time_posted"].dropna().empty else df["time_posted"].dropna().max().isoformat(),
        "status_top": df["Status"].fillna("NULL").value_counts().head(10).to_dict(),
        "creative_type_top": df["Creative type"].fillna("NULL").value_counts().head(10).to_dict(),
        "currency_top": df["Currency"].fillna("NULL").value_counts().head(10).to_dict(),
        "totals": sums,
        "post_date_summary": by_post_date.to_dict(orient="records"),
    }


def main():
    ad_files = [f"050{i}（广告）.xlsx" for i in range(1, 7)]
    result = {
        "live": analyze_live(),
        "ads": [analyze_ad_file(filename) for filename in ad_files],
    }
    print(json.dumps(result, ensure_ascii=False, indent=2, default=str))


if __name__ == "__main__":
    main()
