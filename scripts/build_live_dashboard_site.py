from __future__ import annotations

import json
import re
import sys
from collections import defaultdict
from datetime import datetime
from pathlib import Path

from openpyxl import load_workbook


ROOT_DIR = Path("/Users/inbeing/Desktop/5月直播数据")
BASE_DIR = ROOT_DIR
LIVE_FILE = BASE_DIR / "5.1-5.6直播数据.xlsx"
AD_FILES = sorted(BASE_DIR.glob("05*（广告）.xlsx"))
SITE_DIR = ROOT_DIR / "site" / "live-dashboard-round1"
DATA_JS = ROOT_DIR / "live_dashboard_data.js"
STORE_ID = "store_001"
STORE_NAME = "当前店铺"
FX_DATE = "2026-05-07"
USD_TO_CNY = 6.8032
USD_TO_PHP = 60.758
PHP_TO_CNY = USD_TO_CNY / USD_TO_PHP
RATE_STANDARDS = {
    "room_entry_rate": 12.0,
    "product_impression_rate": 900.0,
    "product_click_rate": 6.0,
    "ctor_rate": 6.0,
    "follow_rate": 1.5,
}


def configure_from_input_dir(input_dir: Path):
    global BASE_DIR, LIVE_FILE, AD_FILES, STORE_NAME
    BASE_DIR = input_dir
    LIVE_FILE = BASE_DIR / "5.1-5.6直播数据.xlsx"
    AD_FILES = sorted(BASE_DIR.glob("05*（广告）.xlsx"))
    STORE_NAME = input_dir.name
    if not LIVE_FILE.exists():
        raise FileNotFoundError(f"缺少直播文件: {LIVE_FILE}")
    if not AD_FILES:
        raise FileNotFoundError(f"缺少广告文件: {BASE_DIR}")


def clean_number(value):
    if value in (None, ""):
        return 0.0
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip()
    text = text.replace("₱", "").replace(",", "").replace("%", "").replace("\u00a0", "")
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


def extract_datetime(text):
    if text in (None, ""):
        return ""
    return str(text).strip()


def pct(value):
    return round(value * 100, 2)


def fmt_money(value):
    return round(float(value), 2)


def convert_php_to_cny(value):
    return round(float(value) * PHP_TO_CNY, 2)


def convert_usd_to_cny(value):
    return round(float(value) * USD_TO_CNY, 2)


def load_live_sessions():
    wb = load_workbook(LIVE_FILE, data_only=True)
    ws = wb.active
    sessions = []
    for r in range(4, ws.max_row + 1):
        row = [ws.cell(r, c).value for c in range(1, 37)]
        start_time = extract_datetime(row[1])
        date = extract_date(start_time)
        if not date:
            continue
        attributed_gmv = clean_number(row[3])
        ad_cost = clean_number(row[34])
        ad_gmv = clean_number(row[35])
        hourly_gmv = clean_number(row[12])
        view_count = int(clean_number(row[9]))
        live_impressions = int(clean_number(row[10]))
        product_clicks = int(clean_number(row[20]))
        product_impressions = int(clean_number(row[23]))
        room_entry_rate = pct(view_count / product_impressions) if product_impressions else 0.0
        product_impression_rate = pct(product_impressions / view_count) if view_count else 0.0
        product_click_rate = pct(product_clicks / product_impressions) if product_impressions else 0.0
        ctor_rate = pct(clean_number(row[21]))
        follow_rate = pct(clean_number(row[26]))
        timeliness_cny = convert_php_to_cny(hourly_gmv)
        issues = []
        if timeliness_cny < 650:
            issues.append("时效低于650元")
        if ad_cost and (ad_gmv / ad_cost) < 10:
            issues.append("ROI偏低")
        if room_entry_rate < RATE_STANDARDS["room_entry_rate"]:
            issues.append("进房率未达标")
        if product_impression_rate < RATE_STANDARDS["product_impression_rate"]:
            issues.append("商品曝光率未达标")
        if product_click_rate < RATE_STANDARDS["product_click_rate"]:
            issues.append("商品点击率偏低")
        if ctor_rate < RATE_STANDARDS["ctor_rate"]:
            issues.append("CTOR未达标")
        if follow_rate < RATE_STANDARDS["follow_rate"]:
            issues.append("关注率偏低")
        session = {
            "session_id": f"{date}-{r}",
            "store_id": STORE_ID,
            "store_name": STORE_NAME,
            "date": date,
            "live_room": row[0] or "",
            "start_time": start_time,
            "duration_hours": round(clean_number(row[2]) / 3600, 2),
            "timeliness_value": round(hourly_gmv, 2),
            "timeliness_cny": timeliness_cny,
            "timeliness_threshold": 650,
            "timeliness_status": "danger" if timeliness_cny < 650 else "healthy",
            "ad_cost_php": fmt_money(ad_cost),
            "ad_cost_cny": convert_php_to_cny(ad_cost),
            "ad_gmv_php": fmt_money(ad_gmv),
            "ad_gmv_cny": convert_php_to_cny(ad_gmv),
            "ad_roi": round(ad_gmv / ad_cost, 2) if ad_cost else 0.0,
            "five_dimensions": [
                {"label": "归因GMV", "value": round(attributed_gmv, 2), "unit": "PHP"},
                {"label": "归因GMV(人民币)", "value": convert_php_to_cny(attributed_gmv), "unit": "CNY"},
                {"label": "观看次数", "value": view_count, "unit": ""},
                {"label": "直播曝光", "value": live_impressions, "unit": ""},
                {"label": "商品点击", "value": product_clicks, "unit": ""},
                {"label": "新粉数", "value": int(clean_number(row[25])), "unit": ""},
            ],
            "core_rates": [
                {"label": "进房率", "value": room_entry_rate, "standard": RATE_STANDARDS["room_entry_rate"]},
                {"label": "商品曝光率", "value": product_impression_rate, "standard": RATE_STANDARDS["product_impression_rate"]},
                {"label": "商品点击率", "value": product_click_rate, "standard": RATE_STANDARDS["product_click_rate"]},
                {"label": "CTOR", "value": ctor_rate, "standard": RATE_STANDARDS["ctor_rate"]},
                {"label": "关注率", "value": follow_rate, "standard": RATE_STANDARDS["follow_rate"]},
            ],
            "detail_metrics": {
                "客户数": int(clean_number(row[5])),
                "归因订单数": int(clean_number(row[7])),
                "归因SKU订单数": int(clean_number(row[8])),
                "平均订单金额(PHP)": fmt_money(clean_number(row[6])),
                "平均订单金额(CNY)": convert_php_to_cny(clean_number(row[6])),
                "每小时曝光次数": round(clean_number(row[11]), 2),
                "千次曝光成交金额(PHP)": fmt_money(clean_number(row[13])),
                "千次曝光成交金额(CNY)": convert_php_to_cny(clean_number(row[13])),
                "千次观看成交金额(PHP)": fmt_money(clean_number(row[24])),
                "千次观看成交金额(CNY)": convert_php_to_cny(clean_number(row[24])),
                "平均观看时长": round(clean_number(row[14]), 2),
                "点赞数": int(clean_number(row[30])),
                "评论数": int(clean_number(row[31])),
                "分享次数": int(clean_number(row[32])),
            },
            "issues": issues,
        }
        sessions.append(session)
    sessions.sort(key=lambda x: x["start_time"], reverse=True)
    return sessions


def normalize_material(row, idx, report_date):
    status = str(row[idx["Status"] - 1] or "").strip() or "UNKNOWN"
    title = str(row[idx["Video title"] - 1] or "").strip()
    posted_at = extract_datetime(row[idx["Time posted"] - 1])
    posted_date = extract_date(posted_at)
    impressions = int(clean_number(row[idx["LIVE ads impressions"] - 1]))
    clicks = int(clean_number(row[idx["LIVE ads clicks"] - 1]))
    ctr = clean_number(row[idx["CTR"] - 1])
    orders = int(clean_number(row[idx["SKU orders"] - 1]))
    cost = clean_number(row[idx["Cost"] - 1])
    gmv = clean_number(row[idx["Gross revenue"] - 1])
    video_views = int(clean_number(row[idx["Video views"] - 1]))
    live_views = int(clean_number(row[idx["LIVE views"] - 1]))
    live_product_clicks = int(clean_number(row[idx["LIVE product clicks"] - 1]))
    live_follows = int(clean_number(row[idx["LIVE follows"] - 1]))
    quality_score = (
        impressions * 0.15
        + clicks * 18
        + ctr * 800
        + video_views * 0.2
        + live_views * 0.8
        + live_product_clicks * 10
        + live_follows * 12
        + orders * 30
        + gmv * 0.02
    )
    return {
        "store_id": STORE_ID,
        "store_name": STORE_NAME,
        "video_id": str(row[idx["Video ID"] - 1] or "").strip(),
        "title": title,
        "posted_at": posted_at,
        "posted_date": posted_date,
        "report_date": report_date,
        "status": status,
        "creative_type": str(row[idx["Creative type"] - 1] or "").strip(),
        "impressions": impressions,
        "clicks": clicks,
        "ctr": round(ctr * 100, 2),
        "orders": orders,
        "cost_usd": fmt_money(cost),
        "cost_cny": convert_usd_to_cny(cost),
        "gmv_usd": fmt_money(gmv),
        "gmv_cny": convert_usd_to_cny(gmv),
        "roi": round(gmv / cost, 2) if cost else 0.0,
        "video_views": video_views,
        "live_views": live_views,
        "live_product_clicks": live_product_clicks,
        "live_follows": live_follows,
        "quality_score": round(quality_score, 2),
    }


def quality_reason(material):
    reasons = []
    if material["clicks"] >= 3:
        reasons.append("点击较高")
    if material["ctr"] >= 2:
        reasons.append("CTR较高")
    if material["impressions"] >= 80:
        reasons.append("曝光较高")
    if material["live_product_clicks"] >= 2:
        reasons.append("带动商品点击")
    if material["status"] == "Delivering":
        reasons.append("正在投放")
    return " / ".join(reasons[:3]) or "综合互动表现较好"


def load_material_days():
    material_days = {}
    all_materials = []
    for path in AD_FILES:
        report_date = f"2026-{path.stem[:2]}-{path.stem[2:4]}"
        wb = load_workbook(path, data_only=True)
        ws = wb.active
        headers = [ws.cell(1, c).value for c in range(1, ws.max_column + 1)]
        idx = {h: i + 1 for i, h in enumerate(headers)}
        materials = []
        for r in range(2, ws.max_row + 1):
            row = [ws.cell(r, c).value for c in range(1, ws.max_column + 1)]
            materials.append(normalize_material(row, idx, report_date))
        materials.sort(key=lambda x: (x["quality_score"], x["impressions"], x["clicks"]), reverse=True)
        all_materials.extend(materials)

        same_day_posted = [m for m in materials if m["posted_date"] == report_date]
        delivering = [m for m in materials if m["status"] == "Delivering"]
        top_quality = []
        for material in materials:
            if material["quality_score"] <= 0:
                continue
            if len(top_quality) >= 8:
                break
            item = dict(material)
            item["quality_reason"] = quality_reason(material)
            top_quality.append(item)

        material_days[report_date] = {
            "date": report_date,
            "summary": {
                "store_id": STORE_ID,
                "store_name": STORE_NAME,
                "total_materials": len(materials),
                "same_day_posted_count": len(same_day_posted),
                "delivering_count": len(delivering),
                "high_quality_count": len(top_quality),
                "in_queue_count": sum(1 for m in materials if m["status"] == "In queue"),
                "total_cost_usd": round(sum(m["cost_usd"] for m in materials), 2),
                "total_cost_cny": round(sum(m["cost_cny"] for m in materials), 2),
                "total_gmv_usd": round(sum(m["gmv_usd"] for m in materials), 2),
                "total_gmv_cny": round(sum(m["gmv_cny"] for m in materials), 2),
                "total_impressions": sum(m["impressions"] for m in materials),
                "total_clicks": sum(m["clicks"] for m in materials),
            },
            "same_day_posted": same_day_posted[:12],
            "delivering": delivering[:12],
            "high_quality": top_quality,
            "all_materials_top": materials[:18],
        }
    return material_days, all_materials


def build_dashboard_data():
    sessions = load_live_sessions()
    material_days, all_materials = load_material_days()
    total_gmv_php = round(sum(s["five_dimensions"][0]["value"] for s in sessions), 2)
    total_gmv_cny = round(sum(s["five_dimensions"][1]["value"] for s in sessions), 2)
    total_ad_cost_php = round(sum(s["ad_cost_php"] for s in sessions), 2)
    total_ad_cost_cny = round(sum(s["ad_cost_cny"] for s in sessions), 2)
    low_timeliness_sessions = [s for s in sessions if s["timeliness_cny"] < s["timeliness_threshold"]]
    available_dates = sorted({s["date"] for s in sessions})
    daily_rollup_map = defaultdict(
        lambda: {
            "store_id": STORE_ID,
            "store_name": STORE_NAME,
            "date": "",
            "session_count": 0,
            "live_gmv_php": 0.0,
            "live_gmv_cny": 0.0,
            "live_ad_cost_php": 0.0,
            "live_ad_cost_cny": 0.0,
            "live_ad_gmv_php": 0.0,
            "live_ad_gmv_cny": 0.0,
            "timeliness_cny_sum": 0.0,
            "low_timeliness_count": 0,
            "material_cost_usd": 0.0,
            "material_cost_cny": 0.0,
            "material_gmv_usd": 0.0,
            "material_gmv_cny": 0.0,
            "delivering_material_count": 0,
            "same_day_posted_count": 0,
        }
    )

    for session in sessions:
        day = daily_rollup_map[session["date"]]
        day["date"] = session["date"]
        day["session_count"] += 1
        day["live_gmv_php"] += session["five_dimensions"][0]["value"]
        day["live_gmv_cny"] += session["five_dimensions"][1]["value"]
        day["live_ad_cost_php"] += session["ad_cost_php"]
        day["live_ad_cost_cny"] += session["ad_cost_cny"]
        day["live_ad_gmv_php"] += session["ad_gmv_php"]
        day["live_ad_gmv_cny"] += session["ad_gmv_cny"]
        day["timeliness_cny_sum"] += session["timeliness_cny"]
        if session["timeliness_cny"] < session["timeliness_threshold"]:
            day["low_timeliness_count"] += 1

    for date, material_day in material_days.items():
        day = daily_rollup_map[date]
        day["date"] = date
        day["material_cost_usd"] += material_day["summary"]["total_cost_usd"]
        day["material_cost_cny"] += material_day["summary"]["total_cost_cny"]
        day["material_gmv_usd"] += material_day["summary"]["total_gmv_usd"]
        day["material_gmv_cny"] += material_day["summary"]["total_gmv_cny"]
        day["delivering_material_count"] += material_day["summary"]["delivering_count"]
        day["same_day_posted_count"] += material_day["summary"]["same_day_posted_count"]

    daily_rollups = []
    for date in sorted(daily_rollup_map):
        item = daily_rollup_map[date]
        live_ad_cost_cny = item["live_ad_cost_cny"]
        material_cost_cny = item["material_cost_cny"]
        live_ad_gmv_cny = item["live_ad_gmv_cny"]
        material_gmv_cny = item["material_gmv_cny"]
        item["avg_timeliness_cny"] = round(
            item["timeliness_cny_sum"] / item["session_count"], 2
        ) if item["session_count"] else 0.0
        item["live_roi"] = round(live_ad_gmv_cny / live_ad_cost_cny, 2) if live_ad_cost_cny else 0.0
        item["short_video_roi"] = round(material_gmv_cny / material_cost_cny, 2) if material_cost_cny else 0.0
        item["short_video_spend_share"] = round(material_cost_cny / live_ad_cost_cny, 4) if live_ad_cost_cny else 0.0
        item["timeliness_cny_sum"] = round(item["timeliness_cny_sum"], 2)
        item["live_gmv_php"] = round(item["live_gmv_php"], 2)
        item["live_gmv_cny"] = round(item["live_gmv_cny"], 2)
        item["live_ad_cost_php"] = round(item["live_ad_cost_php"], 2)
        item["live_ad_cost_cny"] = round(item["live_ad_cost_cny"], 2)
        item["live_ad_gmv_php"] = round(item["live_ad_gmv_php"], 2)
        item["live_ad_gmv_cny"] = round(item["live_ad_gmv_cny"], 2)
        item["material_cost_usd"] = round(item["material_cost_usd"], 2)
        item["material_cost_cny"] = round(item["material_cost_cny"], 2)
        item["material_gmv_usd"] = round(item["material_gmv_usd"], 2)
        item["material_gmv_cny"] = round(item["material_gmv_cny"], 2)
        daily_rollups.append(item)

    data = {
        "meta": {
            "title": "直播数据作战室",
            "generated_at": datetime.now().isoformat(timespec="seconds"),
            "last_updated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "date_range": {
                "start": min(s["date"] for s in sessions),
                "end": max(s["date"] for s in sessions),
            },
            "stores": [
                {
                    "store_id": STORE_ID,
                    "store_name": STORE_NAME,
                    "last_updated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                }
            ],
            "available_dates": available_dates,
            "timeliness_definition": "当前按每小时GMV折算人民币作为直播时效，低于650元标红。",
            "quality_definition": "优质素材按曝光、点击、CTR、商品点击、带粉能力综合评分排序。",
            "rate_standards": RATE_STANDARDS,
            "currency_definition": {
                "live_export_currency": "PHP",
                "ad_export_currency": "USD",
                "cny_display_currency": "CNY",
                "fx_date": FX_DATE,
                "usd_to_cny": round(USD_TO_CNY, 4),
                "usd_to_php": round(USD_TO_PHP, 4),
                "php_to_cny": round(PHP_TO_CNY, 6),
                "php_to_cny_note": "PHP→CNY 由同日 USD→CNY / USD→PHP 推导。",
            },
        },
        "overview": {
            "session_count": len(sessions),
            "live_day_count": len({s['date'] for s in sessions}),
            "total_gmv_php": total_gmv_php,
            "total_gmv_cny": total_gmv_cny,
            "total_ad_cost_php": total_ad_cost_php,
            "total_ad_cost_cny": total_ad_cost_cny,
            "avg_timeliness": round(sum(s["timeliness_value"] for s in sessions) / len(sessions), 2),
            "low_timeliness_count": len(low_timeliness_sessions),
            "material_count": len(all_materials),
            "delivering_material_count": sum(day["summary"]["delivering_count"] for day in material_days.values()),
        },
        "sessions": sessions,
        "material_days": material_days,
        "daily_rollups": daily_rollups,
    }
    return data


def main():
    input_dir = Path(sys.argv[1]).expanduser().resolve() if len(sys.argv) > 1 else ROOT_DIR
    configure_from_input_dir(input_dir)
    SITE_DIR.mkdir(parents=True, exist_ok=True)
    data = build_dashboard_data()
    DATA_JS.write_text(
        "window.LIVE_DASHBOARD_DATA = " + json.dumps(data, ensure_ascii=False, indent=2) + ";\n",
        encoding="utf-8",
    )
    print(f"data written: {DATA_JS}")


if __name__ == "__main__":
    main()
