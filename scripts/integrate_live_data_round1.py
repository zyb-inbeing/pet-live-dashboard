from __future__ import annotations

import csv
import json
import re
from collections import defaultdict
from datetime import datetime
from pathlib import Path

from openpyxl import load_workbook


BASE_DIR = Path("/Users/inbeing/Desktop/5月直播数据")
OUTPUT_DIR = BASE_DIR / "outputs" / "round1_live_data_integration_20260507"
LIVE_FILE = BASE_DIR / "5.1-5.6直播数据.xlsx"
AD_FILES = sorted(BASE_DIR.glob("05*（广告）.xlsx"))


def clean_number(value):
    if value in (None, ""):
        return 0.0
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip()
    if not text:
        return 0.0
    text = (
        text.replace("₱", "")
        .replace(",", "")
        .replace("%", "")
        .replace("\u00a0", "")
        .strip()
    )
    if not text:
        return 0.0
    try:
        return float(text)
    except ValueError:
        return 0.0


def extract_date(text):
    if text in (None, ""):
        return ""
    raw = str(text).strip()
    match = re.match(r"(\d{4}-\d{2}-\d{2})", raw)
    if match:
        return match.group(1)
    try:
        return datetime.fromisoformat(raw).strftime("%Y-%m-%d")
    except ValueError:
        return raw[:10]


def load_live_daily():
    wb = load_workbook(LIVE_FILE, data_only=True)
    ws = wb.active
    headers = [ws.cell(3, c).value for c in range(1, ws.max_column + 1)]
    daily = {}
    for r in range(4, ws.max_row + 1):
        row_values = [ws.cell(r, c).value for c in range(1, ws.max_column + 1)]
        live_date = extract_date(row_values[1])
        if not live_date:
            continue
        if live_date not in daily:
            daily[live_date] = {
                "date": live_date,
                "live_room": row_values[0] or "",
                "live_start_time": row_values[1] or "",
                "live_session_count": 0,
                "live_duration_hours": 0.0,
                "attributed_gmv": 0.0,
                "attributed_order_count": 0,
                "attributed_sku_order_count": 0,
                "attributed_item_count": 0,
                "customer_count": 0,
                "avg_order_value_numerator": 0.0,
                "view_count": 0,
                "impression_count": 0,
                "hourly_impressions_numerator": 0.0,
                "hourly_gmv_numerator": 0.0,
                "gmv_per_1000_impressions_numerator": 0.0,
                "avg_watch_duration_seconds_numerator": 0.0,
                "ctr_a_numerator": 0.0,
                "ctr_b_numerator": 0.0,
                "click_to_order_rate_numerator": 0.0,
                "live_click_rate_numerator": 0.0,
                "sku_order_rate_numerator": 0.0,
                "product_clicks": 0,
                "ctor_sku_order_numerator": 0.0,
                "avg_watch_duration_per_view_seconds_numerator": 0.0,
                "product_impressions": 0,
                "gmv_per_1000_views_numerator": 0.0,
                "new_followers": 0,
                "follow_rate_numerator": 0.0,
                "comment_rate_numerator": 0.0,
                "share_rate_numerator": 0.0,
                "like_rate_numerator": 0.0,
                "like_count": 0,
                "comment_count": 0,
                "share_count": 0,
                "live_sheet_ad_cost": 0.0,
                "live_sheet_ad_gmv": 0.0,
            }
        item = daily[live_date]
        item["live_session_count"] += 1
        item["live_duration_hours"] += clean_number(row_values[2]) / 3600
        item["attributed_gmv"] += clean_number(row_values[3])
        item["attributed_item_count"] += int(clean_number(row_values[4]))
        item["customer_count"] += int(clean_number(row_values[5]))
        item["avg_order_value_numerator"] += clean_number(row_values[6])
        item["attributed_order_count"] += int(clean_number(row_values[7]))
        item["attributed_sku_order_count"] += int(clean_number(row_values[8]))
        item["view_count"] += int(clean_number(row_values[9]))
        item["impression_count"] += int(clean_number(row_values[10]))
        item["hourly_impressions_numerator"] += clean_number(row_values[11])
        item["hourly_gmv_numerator"] += clean_number(row_values[12])
        item["gmv_per_1000_impressions_numerator"] += clean_number(row_values[13])
        item["avg_watch_duration_seconds_numerator"] += clean_number(row_values[14])
        item["ctr_a_numerator"] += clean_number(row_values[15])
        item["ctr_b_numerator"] += clean_number(row_values[16])
        item["click_to_order_rate_numerator"] += clean_number(row_values[17])
        item["live_click_rate_numerator"] += clean_number(row_values[18])
        item["sku_order_rate_numerator"] += clean_number(row_values[19])
        item["product_clicks"] += int(clean_number(row_values[20]))
        item["ctor_sku_order_numerator"] += clean_number(row_values[21])
        item["avg_watch_duration_per_view_seconds_numerator"] += clean_number(row_values[22])
        item["product_impressions"] += int(clean_number(row_values[23]))
        item["gmv_per_1000_views_numerator"] += clean_number(row_values[24])
        item["new_followers"] += int(clean_number(row_values[25]))
        item["follow_rate_numerator"] += clean_number(row_values[26])
        item["comment_rate_numerator"] += clean_number(row_values[27])
        item["share_rate_numerator"] += clean_number(row_values[28])
        item["like_rate_numerator"] += clean_number(row_values[29])
        item["like_count"] += int(clean_number(row_values[30]))
        item["comment_count"] += int(clean_number(row_values[31]))
        item["share_count"] += int(clean_number(row_values[32]))
        item["live_sheet_ad_cost"] += clean_number(row_values[34])
        item["live_sheet_ad_gmv"] += clean_number(row_values[35])

    rows = []
    for date in sorted(daily):
        item = daily[date]
        sessions = item["live_session_count"] or 1
        rows.append(
            {
                "date": item["date"],
                "live_room": item["live_room"],
                "live_start_time": item["live_start_time"],
                "live_session_count": item["live_session_count"],
                "live_duration_hours": round(item["live_duration_hours"], 2),
                "attributed_gmv": round(item["attributed_gmv"], 2),
                "attributed_order_count": item["attributed_order_count"],
                "attributed_sku_order_count": item["attributed_sku_order_count"],
                "attributed_item_count": item["attributed_item_count"],
                "customer_count": item["customer_count"],
                "avg_order_value": round(item["avg_order_value_numerator"] / sessions, 2),
                "view_count": item["view_count"],
                "impression_count": item["impression_count"],
                "hourly_impressions": round(item["hourly_impressions_numerator"] / sessions, 2),
                "hourly_gmv": round(item["hourly_gmv_numerator"] / sessions, 2),
                "gmv_per_1000_impressions": round(item["gmv_per_1000_impressions_numerator"] / sessions, 2),
                "avg_watch_duration_seconds": round(item["avg_watch_duration_seconds_numerator"] / sessions, 2),
                "ctr_a": round(item["ctr_a_numerator"] / sessions, 6),
                "ctr_b": round(item["ctr_b_numerator"] / sessions, 6),
                "click_to_order_rate": round(item["click_to_order_rate_numerator"] / sessions, 6),
                "live_click_rate": round(item["live_click_rate_numerator"] / sessions, 6),
                "sku_order_rate": round(item["sku_order_rate_numerator"] / sessions, 6),
                "product_clicks": item["product_clicks"],
                "ctor_sku_order": round(item["ctor_sku_order_numerator"] / sessions, 6),
                "avg_watch_duration_per_view_seconds": round(
                    item["avg_watch_duration_per_view_seconds_numerator"] / sessions, 2
                ),
                "product_impressions": item["product_impressions"],
                "gmv_per_1000_views": round(item["gmv_per_1000_views_numerator"] / sessions, 2),
                "new_followers": item["new_followers"],
                "follow_rate": round(item["follow_rate_numerator"] / sessions, 6),
                "comment_rate": round(item["comment_rate_numerator"] / sessions, 6),
                "share_rate": round(item["share_rate_numerator"] / sessions, 6),
                "like_rate": round(item["like_rate_numerator"] / sessions, 6),
                "like_count": item["like_count"],
                "comment_count": item["comment_count"],
                "share_count": item["share_count"],
                "live_sheet_ad_cost": round(item["live_sheet_ad_cost"], 2),
                "live_sheet_ad_gmv": round(item["live_sheet_ad_gmv"], 2),
            }
        )
    return rows


def load_ad_daily():
    daily_rows = []
    for path in AD_FILES:
        report_date = f"2026-{path.stem[:2]}-{path.stem[2:4]}"
        wb = load_workbook(path, data_only=True)
        ws = wb.active
        headers = [ws.cell(1, c).value for c in range(1, ws.max_column + 1)]
        idx = {h: i + 1 for i, h in enumerate(headers)}
        status_counter = defaultdict(int)
        unique_video_ids = set()
        unique_titles = set()
        totals = defaultdict(float)
        active_rows = 0
        for r in range(2, ws.max_row + 1):
            video_id = ws.cell(r, idx["Video ID"]).value
            title = ws.cell(r, idx["Video title"]).value
            status = str(ws.cell(r, idx["Status"]).value or "").strip()
            if video_id:
                unique_video_ids.add(str(video_id))
            if title:
                unique_titles.add(str(title).strip())
            status_counter[status or "UNKNOWN"] += 1
            impressions = clean_number(ws.cell(r, idx["LIVE ads impressions"]).value)
            clicks = clean_number(ws.cell(r, idx["LIVE ads clicks"]).value)
            orders = clean_number(ws.cell(r, idx["SKU orders"]).value)
            cost = clean_number(ws.cell(r, idx["Cost"]).value)
            gmv = clean_number(ws.cell(r, idx["Gross revenue"]).value)
            views = clean_number(ws.cell(r, idx["Video views"]).value)
            totals["impressions"] += impressions
            totals["clicks"] += clicks
            totals["orders"] += orders
            totals["cost"] += cost
            totals["gmv"] += gmv
            totals["video_views"] += views
            if impressions > 0 or clicks > 0 or cost > 0 or gmv > 0 or orders > 0:
                active_rows += 1

        ctr = totals["clicks"] / totals["impressions"] if totals["impressions"] else 0.0
        cpc = totals["cost"] / totals["clicks"] if totals["clicks"] else 0.0
        cpm = totals["cost"] / totals["impressions"] * 1000 if totals["impressions"] else 0.0
        roi = totals["gmv"] / totals["cost"] if totals["cost"] else 0.0
        daily_rows.append(
            {
                "date": report_date,
                "ad_file": path.name,
                "ad_row_count": ws.max_row - 1,
                "ad_unique_video_count": len(unique_video_ids),
                "ad_unique_title_count": len(unique_titles),
                "ad_active_row_count": active_rows,
                "ad_status_breakdown": json.dumps(dict(sorted(status_counter.items())), ensure_ascii=False),
                "ad_impressions": int(round(totals["impressions"])),
                "ad_clicks": int(round(totals["clicks"])),
                "ad_orders": int(round(totals["orders"])),
                "ad_cost": round(totals["cost"], 2),
                "ad_gmv": round(totals["gmv"], 2),
                "ad_video_views": int(round(totals["video_views"])),
                "ad_ctr": round(ctr, 6),
                "ad_cpc": round(cpc, 4),
                "ad_cpm": round(cpm, 4),
                "ad_roi": round(roi, 4),
            }
        )
    return daily_rows


def write_csv(path: Path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    if not rows:
        return
    with path.open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)


def build_integrated_daily(live_rows, ad_rows):
    live_by_date = {row["date"]: row for row in live_rows}
    ad_by_date = {row["date"]: row for row in ad_rows}
    all_dates = sorted(set(live_by_date) | set(ad_by_date))
    merged = []
    for date in all_dates:
        live = live_by_date.get(date, {})
        ad = ad_by_date.get(date, {})
        live_ad_cost = live.get("live_sheet_ad_cost", 0.0)
        live_ad_gmv = live.get("live_sheet_ad_gmv", 0.0)
        ad_cost = ad.get("ad_cost", 0.0)
        ad_gmv = ad.get("ad_gmv", 0.0)
        merged.append(
            {
                "date": date,
                "live_room": live.get("live_room", ""),
                "live_start_time": live.get("live_start_time", ""),
                "live_duration_hours": live.get("live_duration_hours", 0.0),
                "live_attributed_gmv": live.get("attributed_gmv", 0.0),
                "live_customers": live.get("customer_count", 0),
                "live_order_count": live.get("attributed_order_count", 0),
                "live_sku_order_count": live.get("attributed_sku_order_count", 0),
                "live_view_count": live.get("view_count", 0),
                "live_impression_count": live.get("impression_count", 0),
                "live_product_clicks": live.get("product_clicks", 0),
                "live_click_to_order_rate": live.get("click_to_order_rate", 0.0),
                "live_click_rate": live.get("live_click_rate", 0.0),
                "live_sku_order_rate": live.get("sku_order_rate", 0.0),
                "live_new_followers": live.get("new_followers", 0),
                "live_like_count": live.get("like_count", 0),
                "live_comment_count": live.get("comment_count", 0),
                "live_share_count": live.get("share_count", 0),
                "live_sheet_ad_cost": live_ad_cost,
                "live_sheet_ad_gmv": live_ad_gmv,
                "live_sheet_ad_roi": round(live_ad_gmv / live_ad_cost, 4) if live_ad_cost else 0.0,
                "ad_file": ad.get("ad_file", ""),
                "ad_row_count": ad.get("ad_row_count", 0),
                "ad_unique_video_count": ad.get("ad_unique_video_count", 0),
                "ad_active_row_count": ad.get("ad_active_row_count", 0),
                "ad_impressions": ad.get("ad_impressions", 0),
                "ad_clicks": ad.get("ad_clicks", 0),
                "ad_orders": ad.get("ad_orders", 0),
                "ad_cost": ad_cost,
                "ad_gmv": ad_gmv,
                "ad_roi": ad.get("ad_roi", 0.0),
                "ad_ctr": ad.get("ad_ctr", 0.0),
                "ad_cpc": ad.get("ad_cpc", 0.0),
                "ad_cpm": ad.get("ad_cpm", 0.0),
                "cost_gap_live_minus_ad_export": round(live_ad_cost - ad_cost, 2),
                "gmv_gap_live_minus_ad_export": round(live_ad_gmv - ad_gmv, 2),
                "source_status": (
                    "live+ad" if live and ad else "live_only" if live else "ad_only"
                ),
            }
        )
    return merged


def build_summary(live_rows, ad_rows, merged_rows):
    live_total_gmv = sum(r["attributed_gmv"] for r in live_rows)
    live_total_ad_cost = sum(r["live_sheet_ad_cost"] for r in live_rows)
    live_total_ad_gmv = sum(r["live_sheet_ad_gmv"] for r in live_rows)
    ad_total_cost = sum(r["ad_cost"] for r in ad_rows)
    ad_total_gmv = sum(r["ad_gmv"] for r in ad_rows)
    return {
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "date_range": {
            "start": min(r["date"] for r in merged_rows),
            "end": max(r["date"] for r in merged_rows),
        },
        "live_days": len(live_rows),
        "ad_days": len(ad_rows),
        "merged_days": len(merged_rows),
        "live_total_gmv": round(live_total_gmv, 2),
        "live_total_ad_cost": round(live_total_ad_cost, 2),
        "live_total_ad_gmv": round(live_total_ad_gmv, 2),
        "live_total_ad_roi": round(live_total_ad_gmv / live_total_ad_cost, 4) if live_total_ad_cost else 0.0,
        "ad_export_total_cost": round(ad_total_cost, 2),
        "ad_export_total_gmv": round(ad_total_gmv, 2),
        "ad_export_total_roi": round(ad_total_gmv / ad_total_cost, 4) if ad_total_cost else 0.0,
        "notes": [
            "广告明细表按文件日期汇总，作为日报快照使用。",
            "直播主表按直播开始时间归到自然日。",
            "广告导出与直播主表中的广告成本/广告GMV口径存在差异，已保留差额字段供后续校对。",
        ],
    }


def main():
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    live_rows = load_live_daily()
    ad_rows = load_ad_daily()
    merged_rows = build_integrated_daily(live_rows, ad_rows)
    summary = build_summary(live_rows, ad_rows, merged_rows)

    write_csv(OUTPUT_DIR / "live_daily.csv", live_rows)
    write_csv(OUTPUT_DIR / "ad_daily.csv", ad_rows)
    write_csv(OUTPUT_DIR / "integrated_daily.csv", merged_rows)
    with (OUTPUT_DIR / "summary.json").open("w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, indent=2)

    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
