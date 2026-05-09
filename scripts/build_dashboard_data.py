import json
from pathlib import Path

import pandas as pd


BASE = Path(__file__).resolve().parent.parent

EXCHANGE_RATES = {
    "PHP_TO_CNY": 0.13,
    "USD_TO_CNY": 7.25,
}

AD_FILE_DATE_MAP = {
    "0501（广告）.xlsx": "2026-05-01",
    "0502（广告）.xlsx": "2026-05-02",
    "0503（广告）.xlsx": "2026-05-03",
    "0504（广告）.xlsx": "2026-05-04",
    "0505（广告）.xlsx": "2026-05-05",
    "0506（广告）.xlsx": "2026-05-06",
}


def clean_money(value):
    if pd.isna(value):
        return 0.0
    if isinstance(value, (int, float)):
        return round(float(value), 6)
    text = str(value).strip()
    if not text:
        return 0.0
    for token in ["₱", "$", ",", " "]:
        text = text.replace(token, "")
    try:
        return round(float(text), 6)
    except ValueError:
        return 0.0


def clean_number(value):
    if pd.isna(value):
        return 0.0
    if isinstance(value, (int, float)):
        return round(float(value), 6)
    text = str(value).strip().replace(",", "")
    if not text:
        return 0.0
    try:
        return round(float(text), 6)
    except ValueError:
        return 0.0


def clean_text(value):
    if pd.isna(value):
        return ""
    return str(value).strip()


def safe_divide(a, b):
    return round(float(a) / float(b), 6) if b not in [0, 0.0, None] else 0.0


def build_live_data():
    raw = pd.read_excel(BASE / "5.1-5.6直播数据.xlsx", header=None)
    headers = raw.iloc[2].tolist()
    df = raw.iloc[3:].copy()
    df.columns = headers
    df = df.reset_index(drop=True)

    live_sessions = []
    for _, row in df.iterrows():
        start_time = pd.to_datetime(row.get("直播开始时间"), errors="coerce")
        date = start_time.strftime("%Y-%m-%d") if pd.notna(start_time) else ""
        live_hours = round(clean_number(row.get("直播时长")) / 3600, 2)
        attributed_gmv_php = clean_money(row.get("归因 GMV"))
        avg_order_amount_php = clean_money(row.get("平均订单金额"))
        live_ad_cost_php = clean_money(row.get("广告成本"))
        live_ad_gmv_php = clean_money(row.get("广告 GMV"))
        item = {
            "date": date,
            "liveRoom": clean_text(row.get("直播间信息")),
            "liveStartTime": start_time.strftime("%Y-%m-%d %H:%M") if pd.notna(start_time) else "",
            "liveDurationSeconds": clean_number(row.get("直播时长")),
            "liveHours": live_hours,
            "attributedGMV_PHP": attributed_gmv_php,
            "attributedGMV_CNY": round(attributed_gmv_php * EXCHANGE_RATES["PHP_TO_CNY"], 2),
            "attributedItemCount": clean_number(row.get("归因成交件数")),
            "customerCount": clean_number(row.get("客户数")),
            "avgOrderAmount_PHP": avg_order_amount_php,
            "avgOrderAmount_CNY": round(avg_order_amount_php * EXCHANGE_RATES["PHP_TO_CNY"], 2),
            "attributedOrderCount": clean_number(row.get("归因订单数")),
            "viewCount": clean_number(row.get("观看次数")),
            "liveImpressionCount": clean_number(row.get("直播曝光次数")),
            "avgWatchDurationSeconds": clean_number(row.get("平均观看时长")),
            "productClickCount": clean_number(row.get("商品点击量")),
            "productImpressionCount": clean_number(row.get("商品曝光次数")),
            "liveAdCost_PHP": live_ad_cost_php,
            "liveAdCost_CNY": round(live_ad_cost_php * EXCHANGE_RATES["PHP_TO_CNY"], 2),
            "liveAdGMV_PHP": live_ad_gmv_php,
            "liveAdGMV_CNY": round(live_ad_gmv_php * EXCHANGE_RATES["PHP_TO_CNY"], 2),
            "followCount": clean_number(row.get("新粉数")),
            "commentCount": clean_number(row.get("评论数")),
            "shareCount": clean_number(row.get("分享次数")),
            "likeCount": clean_number(row.get("点赞数")),
        }
        live_sessions.append(item)

    live_daily = []
    session_df = pd.DataFrame(live_sessions)
    for date, group in session_df.groupby("date"):
        order_count = group["attributedOrderCount"].sum()
        item = {
            "date": date,
            "liveSessionCount": int(group.shape[0]),
            "GMV_PHP": round(group["attributedGMV_PHP"].sum(), 2),
            "GMV_CNY": round(group["attributedGMV_CNY"].sum(), 2),
            "orderCount": round(order_count, 2),
            "itemCount": round(group["attributedItemCount"].sum(), 2),
            "customerCount": round(group["customerCount"].sum(), 2),
            "avgOrderAmount_PHP": round(safe_divide(group["attributedGMV_PHP"].sum(), order_count), 2),
            "avgOrderAmount_CNY": round(safe_divide(group["attributedGMV_CNY"].sum(), order_count), 2),
            "liveHours": round(group["liveHours"].sum(), 2),
            "liveImpressionCount": round(group["liveImpressionCount"].sum(), 2),
            "viewCount": round(group["viewCount"].sum(), 2),
            "entryRate": round(safe_divide(group["viewCount"].sum(), group["liveImpressionCount"].sum()), 6),
            "productImpressionCount": round(group["productImpressionCount"].sum(), 2),
            "productClickCount": round(group["productClickCount"].sum(), 2),
            "productClickRate": round(safe_divide(group["productClickCount"].sum(), group["productImpressionCount"].sum()), 6),
            "conversionRate": round(safe_divide(order_count, group["productClickCount"].sum()), 6),
            "avgWatchDurationSeconds": round(safe_divide((group["avgWatchDurationSeconds"] * group["viewCount"]).sum(), group["viewCount"].sum()), 2),
            "followCount": round(group["followCount"].sum(), 2),
            "liveAdCost_PHP": round(group["liveAdCost_PHP"].sum(), 2),
            "liveAdCost_CNY": round(group["liveAdCost_CNY"].sum(), 2),
            "liveAdGMV_PHP": round(group["liveAdGMV_PHP"].sum(), 2),
            "liveAdGMV_CNY": round(group["liveAdGMV_CNY"].sum(), 2),
            "liveAdROI": round(safe_divide(group["liveAdGMV_CNY"].sum(), group["liveAdCost_CNY"].sum()), 6),
        }
        live_daily.append(item)

    return live_sessions, sorted(live_daily, key=lambda x: x["date"])


def build_ads_data():
    ads_creatives = []
    ads_daily = []
    for filename, data_date in AD_FILE_DATE_MAP.items():
        df = pd.read_excel(BASE / filename)
        rows = []
        for _, row in df.iterrows():
            ad_cost_usd = clean_money(row.get("Cost"))
            gross_revenue_usd = clean_money(row.get("Gross revenue"))
            roi_value = clean_number(row.get("ROI"))
            if ad_cost_usd > 0 and gross_revenue_usd > 0:
                roi_value = round(safe_divide(gross_revenue_usd, ad_cost_usd), 6)
            item = {
                "dataDate": data_date,
                "videoId": clean_text(row.get("Video ID")),
                "videoTitle": clean_text(row.get("Video title")),
                "timePosted": clean_text(row.get("Time posted")),
                "status": clean_text(row.get("Status")) or "暂无数据",
                "liveAdsImpressions": clean_number(row.get("LIVE ads impressions")),
                "adCost_USD": round(ad_cost_usd, 2),
                "adCost_CNY": round(ad_cost_usd * EXCHANGE_RATES["USD_TO_CNY"], 2),
                "liveAdsClicks": clean_number(row.get("LIVE ads clicks")),
                "CTR": clean_number(row.get("CTR")),
                "skuOrders": clean_number(row.get("SKU orders")),
                "grossRevenue_USD": round(gross_revenue_usd, 2),
                "grossRevenue_CNY": round(gross_revenue_usd * EXCHANGE_RATES["USD_TO_CNY"], 2),
                "ROI": round(roi_value, 6),
                "liveViews": clean_number(row.get("LIVE views")),
                "liveProductClicks": clean_number(row.get("LIVE product clicks")),
                "avgLiveViewDuration": clean_number(row.get("Average LIVE view duration")),
            }
            rows.append(item)
            ads_creatives.append(item)

        group = pd.DataFrame(rows)
        impressions = group["liveAdsImpressions"].sum()
        clicks = group["liveAdsClicks"].sum()
        cost_usd = group["adCost_USD"].sum()
        revenue_usd = group["grossRevenue_USD"].sum()
        ads_daily.append(
            {
                "date": data_date,
                "creativeCount": int(group.shape[0]),
                "activeCreativeCount": int((group["status"] == "Delivering").sum()),
                "liveAdsImpressions": round(impressions, 2),
                "adCost_USD": round(cost_usd, 2),
                "adCost_CNY": round(cost_usd * EXCHANGE_RATES["USD_TO_CNY"], 2),
                "liveAdsClicks": round(clicks, 2),
                "CTR": round(safe_divide(clicks, impressions), 6),
                "skuOrders": round(group["skuOrders"].sum(), 2),
                "grossRevenue_USD": round(revenue_usd, 2),
                "grossRevenue_CNY": round(revenue_usd * EXCHANGE_RATES["USD_TO_CNY"], 2),
                "ROI": round(safe_divide(revenue_usd, cost_usd), 6) if cost_usd > 0 else 0.0,
                "liveViews": round(group["liveViews"].sum(), 2),
                "liveProductClicks": round(group["liveProductClicks"].sum(), 2),
                "avgLiveViewDuration": round(safe_divide((group["avgLiveViewDuration"] * group["liveViews"]).sum(), group["liveViews"].sum()), 2),
            }
        )

    return ads_creatives, sorted(ads_daily, key=lambda x: x["date"])


def main():
    live_sessions, live_daily = build_live_data()
    ads_creatives, ads_daily = build_ads_data()
    payload = {
        "exchangeRates": EXCHANGE_RATES,
        "lastUpdated": pd.Timestamp.now().strftime("%Y-%m-%d %H:%M:%S"),
        "dateRange": {"start": "2026-05-01", "end": "2026-05-06"},
        "liveSessions": live_sessions,
        "liveDaily": live_daily,
        "adCreatives": ads_creatives,
        "adDaily": ads_daily,
    }
    output = "const dashboardData = " + json.dumps(payload, ensure_ascii=False, indent=2) + ";\n"
    output += "const exchangeRates = dashboardData.exchangeRates;\n"
    (BASE / "dashboard_data.js").write_text(output, encoding="utf-8")


if __name__ == "__main__":
    main()
