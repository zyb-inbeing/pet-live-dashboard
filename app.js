const STORAGE_KEY = "pet-supplies-live-dashboard-v2-fs0258";
const REMOTE_API_PATH = "/api/dashboard-data";
const defaultRawData = window.LIVE_DASHBOARD_DATA || {};
const DEFAULT_COUNTRY_ID = "country_ph";
const DEFAULT_COUNTRY_NAME = "菲律宾";
const DEFAULT_STORE_ID = "store_001";
const DEFAULT_STORE_NAME = "当前店铺";
const EXCHANGE_RATES = { PHP_TO_CNY: 0.13, USD_TO_CNY: 7.25 };

const trendMetricOptions = [
  { key: "GMV_CNY", label: "GMV_CNY", type: "currency" },
  { key: "orderCount", label: "订单数", type: "number" },
  { key: "itemCount", label: "成交件数", type: "number" },
  { key: "timeliness", label: "时效趋势", type: "currency" },
  { key: "liveAdCost_CNY", label: "消耗趋势", type: "currency" },
  { key: "viewCount", label: "观看次数", type: "number" },
  { key: "liveAdGMV_CNY", label: "广告归因GMV_CNY", type: "currency" },
  { key: "entryRate", label: "观看点击率", type: "percent" },
  { key: "productExposureRate", label: "商品曝光率", type: "percent" },
  { key: "productClickRate", label: "商品点击率", type: "percent" },
  { key: "conversionRate", label: "点击成交转化率", type: "percent" },
];

let activeData = loadPersistedDataset() || normalizeDataset(defaultRawData);
let hasUnsavedChanges = false;
let pendingDatasetName = "";
let remoteDatasetSignature = "";

const state = {
  countryId: activeData.meta?.countries?.[0]?.country_id || "all",
  storeId: activeData.meta?.stores?.[0]?.store_id || "",
  period: "custom",
  fromDate: activeData.meta?.date_range?.start || activeData.meta?.available_dates?.[0] || "",
  toDate:
    activeData.meta?.date_range?.end ||
    activeData.meta?.available_dates?.[activeData.meta?.available_dates?.length - 1] ||
    "",
  trendMetric: "GMV_CNY",
  creativeSort: "roiDesc",
  videoIdQuery: "",
  liveSortAsc: true,
  selectedTrendPointIndex: null,
};

function isRemoteMode() {
  return typeof window !== "undefined" && /^https?:$/.test(window.location.protocol || "");
}

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function safeNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function safeDivide(a, b) {
  const denominator = safeNumber(b, 0);
  if (!denominator) return 0;
  const result = safeNumber(a, 0) / denominator;
  return Number.isFinite(result) ? result : 0;
}

function formatNumber(value, digits = 0) {
  return new Intl.NumberFormat("zh-CN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(safeNumber(value, 0));
}

function formatCNY(value) {
  return `¥${formatNumber(value, 2)}`;
}

function formatPHP(value) {
  return `₱${formatNumber(value, 2)}`;
}

function formatUSD(value) {
  return `$${formatNumber(value, 2)}`;
}

function formatPercent(value, digits = 2) {
  return `${formatNumber(safeNumber(value, 0) * 100, digits)}%`;
}

function formatRatio(value) {
  if (!safeNumber(value, 0)) return "暂无数据";
  return `${formatNumber(value, 2)}x`;
}

function formatHours(value) {
  return `${formatNumber(value, 2)}h`;
}

function formatSeconds(value) {
  return `${formatNumber(value, 2)}s`;
}

function formatDateShort(value) {
  if (!value) return "-";
  const [year, month, day] = value.split("-");
  if (!year || !month || !day) return value;
  return `${month}.${day}`;
}

function toDate(value) {
  return new Date(`${value}T00:00:00`);
}

function addDays(value, offset) {
  const date = toDate(value);
  date.setDate(date.getDate() + offset);
  return date.toISOString().slice(0, 10);
}

function weekStart(value) {
  const date = toDate(value);
  const day = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - day);
  return date.toISOString().slice(0, 10);
}

function weekEnd(value) {
  return addDays(weekStart(value), 6);
}

function monthStart(value) {
  const date = toDate(value);
  return new Date(date.getFullYear(), date.getMonth(), 1).toISOString().slice(0, 10);
}

function monthEnd(value) {
  const date = toDate(value);
  return new Date(date.getFullYear(), date.getMonth() + 1, 0).toISOString().slice(0, 10);
}

function parseMoney(value) {
  if (value === null || value === undefined || value === "") return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const normalized = String(value).replace(/[₱$¥,\s]/g, "");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parsePercent(value) {
  if (value === null || value === undefined || value === "") return 0;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return 0;
    return value > 1 ? value / 100 : value;
  }
  const text = String(value).trim();
  const parsed = Number.parseFloat(text.replace("%", ""));
  if (!Number.isFinite(parsed)) return 0;
  return text.includes("%") || parsed > 1 ? parsed / 100 : parsed;
}

function normalizeHeader(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .replace(/\n/g, " ")
    .trim();
}

function excelSerialToDateTime(value) {
  const serial = Number(value);
  if (!Number.isFinite(serial)) return String(value || "");
  const utcDays = Math.floor(serial - 25569);
  const utcValue = utcDays * 86400;
  const dateInfo = new Date(utcValue * 1000);
  const fractional = serial - Math.floor(serial);
  const totalSeconds = Math.round(fractional * 86400);
  const hours = String(Math.floor(totalSeconds / 3600)).padStart(2, "0");
  const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, "0");
  const date = dateInfo.toISOString().slice(0, 10);
  return `${date} ${hours}:${minutes}`;
}

function ensureDateString(value) {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "number") return excelSerialToDateTime(value);
  const text = String(value).trim().replace(/\//g, "-");
  const match = text.match(/^(\d{4}-\d{1,2}-\d{1,2})(?:\s+(\d{1,2}:\d{2}))?/);
  if (!match) return text;
  const [year, month, day] = match[1].split("-");
  const date = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  return match[2] ? `${date} ${match[2]}` : date;
}

function getDatePart(value) {
  const text = ensureDateString(value);
  const match = text.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : "";
}

function loadPersistedDataset() {
  if (typeof window === "undefined" || !window.localStorage) return null;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (!saved) return null;
    const parsed = JSON.parse(saved);
    return validateDatasetShape(parsed) ? normalizeDataset(parsed) : null;
  } catch (error) {
    console.warn("load persisted live dashboard dataset failed", error);
    return null;
  }
}

function persistDataset() {
  if (typeof window === "undefined" || !window.localStorage) return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(activeData));
}

function getDatasetSignature(dataset) {
  return JSON.stringify({
    updated: dataset?.meta?.last_updated_at || "",
    generated: dataset?.meta?.generated_at || "",
    storeCount: safeArray(dataset?.meta?.stores).length,
    dateCount: safeArray(dataset?.meta?.available_dates).length,
  });
}

async function fetchRemoteDataset() {
  if (!isRemoteMode()) return null;
  try {
    const response = await fetch(REMOTE_API_PATH, { cache: "no-store" });
    if (!response.ok) return null;
    const payload = await response.json();
    if (!validateDatasetShape(payload)) return null;
    return normalizeDataset(payload);
  } catch (error) {
    console.warn("fetch remote dataset failed", error);
    return null;
  }
}

async function pushRemoteDataset(dataset) {
  if (!isRemoteMode()) return { ok: true, remote: false };
  const response = await fetch(REMOTE_API_PATH, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(dataset),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `远程保存失败：${response.status}`);
  }
  return response.json().catch(() => ({ ok: true, remote: true }));
}

function validateDatasetShape(raw) {
  const source = raw?.LIVE_DASHBOARD_DATA || raw;
  return Boolean(
    source &&
      source.meta &&
      Array.isArray(source.sessions) &&
      Array.isArray(source.daily_rollups) &&
      typeof source.material_days === "object"
  );
}

function normalizeDataset(raw) {
  const source = raw?.LIVE_DASHBOARD_DATA || raw;
  const meta = source.meta || {};
  const stores = safeArray(meta.stores).map((store, index) => {
    const fallbackCountryName =
      store.country_name ||
      store.country ||
      source.sessions?.find((item) => item.store_id === store.store_id)?.country_name ||
      DEFAULT_COUNTRY_NAME;
    const fallbackCountryId = store.country_id || (index === 0 ? DEFAULT_COUNTRY_ID : `country_${index + 1}`);
    return {
      ...store,
      country_id: fallbackCountryId,
      country_name: fallbackCountryName,
    };
  });
  const countriesMap = new Map();
  stores.forEach((store) => {
    if (!countriesMap.has(store.country_id)) {
      countriesMap.set(store.country_id, { country_id: store.country_id, country_name: store.country_name });
    }
  });
  const countries = [...countriesMap.values()];
  return {
    ...source,
    meta: {
      ...meta,
      title: meta.title || "宠物用品直播看板",
      stores: stores.length
        ? stores
        : [
            {
              store_id: DEFAULT_STORE_ID,
              store_name: DEFAULT_STORE_NAME,
              country_id: DEFAULT_COUNTRY_ID,
              country_name: DEFAULT_COUNTRY_NAME,
            },
          ],
      countries: countries.length ? countries : [{ country_id: DEFAULT_COUNTRY_ID, country_name: DEFAULT_COUNTRY_NAME }],
      available_dates: safeArray(meta.available_dates),
      date_range: meta.date_range || { start: "", end: "" },
      currency_definition: meta.currency_definition || {},
    },
  };
}

function syncStateToActiveData() {
  const countries = safeArray(activeData.meta?.countries);
  if (!countries.find((item) => item.country_id === state.countryId)) {
    state.countryId = countries[0]?.country_id || "all";
  }
  const stores = getScopedStores();
  if (!stores.find((item) => item.store_id === state.storeId)) {
    state.storeId = stores[0]?.store_id || activeData.meta?.stores?.[0]?.store_id || "";
  }
  const availableDates = safeArray(activeData.meta?.available_dates);
  if (!availableDates.includes(state.fromDate)) {
    state.fromDate = activeData.meta?.date_range?.start || availableDates[0] || "";
  }
  if (!availableDates.includes(state.toDate)) {
    state.toDate = activeData.meta?.date_range?.end || availableDates[availableDates.length - 1] || "";
  }
}

async function parseXlsxFile(file) {
  if (!window.JSZip) {
    throw new Error("当前环境缺少 Excel 解析能力");
  }
  const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
  const parser = new DOMParser();
  const parseXml = async (path) => {
    const entry = zip.file(path);
    if (!entry) return null;
    const text = await entry.async("string");
    return parser.parseFromString(text, "application/xml");
  };
  const listByLocalName = (root, name) =>
    [...root.getElementsByTagName("*")].filter((node) => node.localName === name);
  const sharedStringsDoc = await parseXml("xl/sharedStrings.xml");
  const sharedStrings = sharedStringsDoc
    ? listByLocalName(sharedStringsDoc, "si").map((node) =>
        listByLocalName(node, "t")
          .map((item) => item.textContent || "")
          .join("")
      )
    : [];
  const workbookDoc = await parseXml("xl/workbook.xml");
  const relsDoc = await parseXml("xl/_rels/workbook.xml.rels");
  if (!workbookDoc || !relsDoc) throw new Error(`无法解析文件：${file.name}`);
  const relMap = {};
  listByLocalName(relsDoc, "Relationship").forEach((rel) => {
    relMap[rel.getAttribute("Id")] = rel.getAttribute("Target");
  });
  const firstSheet = listByLocalName(workbookDoc, "sheet")[0];
  if (!firstSheet) throw new Error(`文件没有可读取的工作表：${file.name}`);
  const relId = firstSheet.getAttribute("r:id") || firstSheet.getAttribute("id");
  const target = relMap[relId];
  if (!target) throw new Error(`工作表关系缺失：${file.name}`);
  const sheetPath = target.startsWith("xl/") ? target : `xl/${target.replace(/^\//, "")}`;
  const sheetDoc = await parseXml(sheetPath);
  if (!sheetDoc) throw new Error(`无法读取工作表：${file.name}`);

  const colToIndex = (ref) => {
    const letters = String(ref || "").replace(/\d+/g, "");
    let result = 0;
    [...letters].forEach((char) => {
      result = result * 26 + char.charCodeAt(0) - 64;
    });
    return Math.max(0, result - 1);
  };

  const rows = listByLocalName(sheetDoc, "row").map((rowNode) => {
    const cells = [];
    listByLocalName(rowNode, "c").forEach((cell) => {
      const index = colToIndex(cell.getAttribute("r"));
      const type = cell.getAttribute("t");
      const valueNode = listByLocalName(cell, "v")[0];
      const inlineNode = listByLocalName(cell, "t")[0];
      let value = "";
      if (type === "s") {
        value = sharedStrings[safeNumber(valueNode?.textContent, 0)] || "";
      } else if (type === "inlineStr") {
        value = inlineNode?.textContent || "";
      } else if (type === "b") {
        value = valueNode?.textContent === "1";
      } else if (valueNode) {
        const raw = valueNode.textContent || "";
        const numeric = Number(raw);
        value = Number.isFinite(numeric) ? numeric : raw;
      } else {
        value = inlineNode?.textContent || "";
      }
      cells[index] = value;
    });
    return cells;
  });

  const headerRow = rows[0] || [];
  const headers = [];
  const seen = new Map();
  headerRow.forEach((cell) => {
    const base = normalizeHeader(cell);
    if (!base) {
      headers.push("");
      return;
    }
    const count = (seen.get(base) || 0) + 1;
    seen.set(base, count);
    headers.push(count > 1 ? `${base}__${count}` : base);
  });
  const records = rows.slice(1).filter((row) => row.some((cell) => cell !== "" && cell !== undefined && cell !== null)).map((row) => {
    const record = {};
    headers.forEach((header, index) => {
      if (header) record[header] = row[index];
    });
    return record;
  });
  return { name: file.name, rows: records };
}

function buildSessionFromLiveRow(row, index) {
  const startTime = ensureDateString(row["直播开始时间"]);
  const date = getDatePart(startTime);
  const durationSeconds = safeNumber(row["直播时长"], 0);
  const durationHours = durationSeconds > 0 ? durationSeconds / 3600 : 0;
  const gmvPHP = parseMoney(row["归因 GMV"]);
  const gmvCNY = Number((gmvPHP * EXCHANGE_RATES.PHP_TO_CNY).toFixed(2));
  const adCostPHP = parseMoney(row["广告成本"]);
  const adCostCNY = Number((adCostPHP * EXCHANGE_RATES.PHP_TO_CNY).toFixed(2));
  const adGMVPHP = parseMoney(row["广告 GMV"]);
  const adGMVCNY = Number((adGMVPHP * EXCHANGE_RATES.PHP_TO_CNY).toFixed(2));
  const viewCount = safeNumber(row["观看次数"], 0);
  const productImpressionCount = safeNumber(row["商品曝光次数"], 0);
  const productClickCount = safeNumber(row["商品点击量"], 0);
  const orderCount = safeNumber(row["归因订单数"], 0);
  const itemCount = safeNumber(row["归因成交件数"] ?? row["归因 SKU 订单数"], 0);
  const followCount = safeNumber(row["新粉数"], 0);
  const entryRate = safeDivide(viewCount, safeNumber(row["直播曝光次数"], 0)) * 100;
  const productExposureRate = safeDivide(productImpressionCount, viewCount) * 100;
  const productClickRate = safeDivide(productClickCount, productImpressionCount) * 100;
  const conversionRate = safeDivide(orderCount, productClickCount) * 100;
  const followRate = safeDivide(followCount, viewCount) * 100;
  const timelinessCNY = safeDivide(gmvCNY, durationHours);
  return {
    session_id: `${date || "unknown"}-${index + 1}`,
    store_id: DEFAULT_STORE_ID,
    store_name: DEFAULT_STORE_NAME,
    country_id: DEFAULT_COUNTRY_ID,
    country_name: DEFAULT_COUNTRY_NAME,
    date,
    live_room: row["直播间信息"] || DEFAULT_STORE_NAME,
    start_time: startTime,
    duration_hours: Number(durationHours.toFixed(2)),
    timeliness_value: Number(safeDivide(gmvPHP, durationHours).toFixed(2)),
    timeliness_cny: Number(timelinessCNY.toFixed(2)),
    timeliness_threshold: 650,
    timeliness_status: timelinessCNY < 650 ? "danger" : "normal",
    ad_cost_php: Number(adCostPHP.toFixed(2)),
    ad_cost_cny: adCostCNY,
    ad_gmv_php: Number(adGMVPHP.toFixed(2)),
    ad_gmv_cny: adGMVCNY,
    ad_roi: Number(safeDivide(adGMVCNY, adCostCNY).toFixed(2)),
    five_dimensions: [
      { label: "归因GMV", value: Number(gmvPHP.toFixed(2)), unit: "PHP" },
      { label: "归因GMV(人民币)", value: gmvCNY, unit: "CNY" },
      { label: "观看次数", value: viewCount, unit: "" },
      { label: "直播曝光", value: safeNumber(row["直播曝光次数"], 0), unit: "" },
      { label: "商品点击", value: productClickCount, unit: "" },
      { label: "新粉数", value: followCount, unit: "" },
    ],
    core_rates: [
      { label: "观看点击率", value: Number(entryRate.toFixed(2)), standard: 12 },
      { label: "商品曝光率", value: Number(productExposureRate.toFixed(2)), standard: 900 },
      { label: "商品点击率", value: Number(productClickRate.toFixed(2)), standard: 6 },
      { label: "点击成交转化率", value: Number(conversionRate.toFixed(2)), standard: 6 },
      { label: "关注率", value: Number(followRate.toFixed(2)), standard: 1.5 },
    ],
    detail_metrics: {
      客户数: safeNumber(row["客户数"], 0),
      归因订单数: orderCount,
      归因SKU订单数: itemCount,
      "平均订单金额(PHP)": parseMoney(row["平均订单金额"]),
      "平均订单金额(CNY)": Number((parseMoney(row["平均订单金额"]) * EXCHANGE_RATES.PHP_TO_CNY).toFixed(2)),
      每小时曝光次数: safeNumber(row["每小时曝光次数"], 0),
      "千次曝光成交金额(PHP)": parseMoney(row["千次曝光成交金额"]),
      "千次曝光成交金额(CNY)": Number((parseMoney(row["千次曝光成交金额"]) * EXCHANGE_RATES.PHP_TO_CNY).toFixed(2)),
      "千次观看成交金额(PHP)": parseMoney(row["千次观看成交金额"]),
      "千次观看成交金额(CNY)": Number((parseMoney(row["千次观看成交金额"]) * EXCHANGE_RATES.PHP_TO_CNY).toFixed(2)),
      平均观看时长: safeNumber(row["平均观看时长"], 0),
      点赞数: safeNumber(row["点赞数"], 0),
      评论数: safeNumber(row["评论数"], 0),
      分享次数: safeNumber(row["分享次数"], 0),
    },
    issues: [
      ...(timelinessCNY < 650 ? ["时效低于650元"] : []),
      ...(entryRate < 12 ? ["观看点击率未达标"] : []),
    ],
  };
}

function qualityReasonFromCreative(creative) {
  if (creative.ROI >= 2) return "ROI 高于 2，可优先验证放量空间";
  if (creative.liveProductClicks >= 3) return "商品点击反馈较强，可继续放大测试";
  if (creative.CTR >= 0.03) return "CTR 较高，说明素材吸引力较强";
  return "综合点击与曝光表现较稳";
}

function buildDatasetFromExcelRows(liveRows, adFilePayloads) {
  const sessions = liveRows.map((row, index) => buildSessionFromLiveRow(row, index)).filter((row) => row.date);
  const adCreatives = adFilePayloads.flatMap(({ reportDate, rows }) =>
    rows.map((row) => {
      const costUSD = parseMoney(row["Cost"]);
      const gmvUSD = parseMoney(row["Gross revenue"]);
      const ctr = parsePercent(row["CTR"]);
      const creative = {
        store_id: DEFAULT_STORE_ID,
        store_name: DEFAULT_STORE_NAME,
        country_id: DEFAULT_COUNTRY_ID,
        country_name: DEFAULT_COUNTRY_NAME,
        video_id: String(row["Video ID"] || ""),
        title: row["Video title"] || "暂无标题",
        posted_at: ensureDateString(row["Time posted"]),
        posted_date: getDatePart(row["Time posted"]),
        report_date: reportDate,
        status: row["Status"] || "暂无数据",
        creative_type: row["Creative type"] || "",
        impressions: safeNumber(row["LIVE ads impressions"], 0),
        clicks: safeNumber(row["LIVE ads clicks"], 0),
        ctr: Number((ctr * 100).toFixed(2)),
        orders: safeNumber(row["SKU orders"], 0),
        cost_usd: Number(costUSD.toFixed(2)),
        cost_cny: Number((costUSD * EXCHANGE_RATES.USD_TO_CNY).toFixed(2)),
        gmv_usd: Number(gmvUSD.toFixed(2)),
        gmv_cny: Number((gmvUSD * EXCHANGE_RATES.USD_TO_CNY).toFixed(2)),
        roi: safeNumber(row["ROI"], 0) || Number(safeDivide(gmvUSD, costUSD).toFixed(2)),
        video_views: safeNumber(row["Video views"], 0),
        live_views: safeNumber(row["LIVE views"], 0),
        live_product_clicks: safeNumber(row["LIVE product clicks"], 0),
        live_follows: safeNumber(row["LIVE follows"], 0),
      };
      creative.quality_score = Number(
        (
          creative.ctr * 8 +
          creative.live_product_clicks * 4 +
          creative.live_views * 0.2 +
          creative.roi * 12 +
          creative.live_follows * 3
        ).toFixed(2)
      );
      return creative;
    })
  );

  const rollupMap = new Map();
  sessions.forEach((session) => {
    if (!rollupMap.has(session.date)) {
      rollupMap.set(session.date, {
        store_id: DEFAULT_STORE_ID,
        store_name: DEFAULT_STORE_NAME,
        date: session.date,
        session_count: 0,
        live_gmv_php: 0,
        live_gmv_cny: 0,
        live_ad_cost_php: 0,
        live_ad_cost_cny: 0,
        live_ad_gmv_php: 0,
        live_ad_gmv_cny: 0,
        timeliness_cny_sum: 0,
        low_timeliness_count: 0,
        material_cost_usd: 0,
        material_cost_cny: 0,
        material_gmv_usd: 0,
        material_gmv_cny: 0,
        delivering_material_count: 0,
        same_day_posted_count: 0,
      });
    }
    const row = rollupMap.get(session.date);
    row.session_count += 1;
    row.live_gmv_php += session.five_dimensions[0].value;
    row.live_gmv_cny += session.five_dimensions[1].value;
    row.live_ad_cost_php += session.ad_cost_php;
    row.live_ad_cost_cny += session.ad_cost_cny;
    row.live_ad_gmv_php += session.ad_gmv_php;
    row.live_ad_gmv_cny += session.ad_gmv_cny;
    row.timeliness_cny_sum += session.timeliness_cny;
    row.low_timeliness_count += session.timeliness_cny < 650 ? 1 : 0;
  });

  adCreatives.forEach((creative) => {
    if (!rollupMap.has(creative.report_date)) {
      rollupMap.set(creative.report_date, {
        store_id: DEFAULT_STORE_ID,
        store_name: DEFAULT_STORE_NAME,
        date: creative.report_date,
        session_count: 0,
        live_gmv_php: 0,
        live_gmv_cny: 0,
        live_ad_cost_php: 0,
        live_ad_cost_cny: 0,
        live_ad_gmv_php: 0,
        live_ad_gmv_cny: 0,
        timeliness_cny_sum: 0,
        low_timeliness_count: 0,
        material_cost_usd: 0,
        material_cost_cny: 0,
        material_gmv_usd: 0,
        material_gmv_cny: 0,
        delivering_material_count: 0,
        same_day_posted_count: 0,
      });
    }
    const row = rollupMap.get(creative.report_date);
    row.material_cost_usd += creative.cost_usd;
    row.material_cost_cny += creative.cost_cny;
    row.material_gmv_usd += creative.gmv_usd;
    row.material_gmv_cny += creative.gmv_cny;
    row.delivering_material_count += String(creative.status).toLowerCase().includes("deliver") ? 1 : 0;
    row.same_day_posted_count += creative.posted_date === creative.report_date ? 1 : 0;
  });

  const daily_rollups = [...rollupMap.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((row) => {
      const avgTimeliness = row.session_count ? safeDivide(row.live_gmv_cny, sessions.filter((item) => item.date === row.date).reduce((sum, item) => sum + item.duration_hours, 0)) : 0;
      return {
        ...row,
        live_gmv_php: Number(row.live_gmv_php.toFixed(2)),
        live_gmv_cny: Number(row.live_gmv_cny.toFixed(2)),
        live_ad_cost_php: Number(row.live_ad_cost_php.toFixed(2)),
        live_ad_cost_cny: Number(row.live_ad_cost_cny.toFixed(2)),
        live_ad_gmv_php: Number(row.live_ad_gmv_php.toFixed(2)),
        live_ad_gmv_cny: Number(row.live_ad_gmv_cny.toFixed(2)),
        material_cost_usd: Number(row.material_cost_usd.toFixed(2)),
        material_cost_cny: Number(row.material_cost_cny.toFixed(2)),
        material_gmv_usd: Number(row.material_gmv_usd.toFixed(2)),
        material_gmv_cny: Number(row.material_gmv_cny.toFixed(2)),
        avg_timeliness_cny: Number(avgTimeliness.toFixed(2)),
        live_roi: Number(safeDivide(row.live_ad_gmv_cny, row.live_ad_cost_cny).toFixed(2)),
        short_video_roi: Number(safeDivide(row.material_gmv_usd, row.material_cost_usd).toFixed(2)),
        short_video_spend_share: Number(safeDivide(row.material_cost_cny, row.live_ad_cost_cny).toFixed(4)),
      };
    });

  const material_days = {};
  daily_rollups.forEach((rollup) => {
    const dayCreatives = adCreatives.filter((item) => item.report_date === rollup.date);
    const sameDayPosted = dayCreatives
      .filter((item) => item.posted_date === rollup.date)
      .sort((a, b) => b.cost_cny - a.cost_cny || b.live_views - a.live_views)
      .slice(0, 12);
    const delivering = dayCreatives
      .filter((item) => String(item.status).toLowerCase().includes("deliver"))
      .sort((a, b) => b.cost_cny - a.cost_cny || b.live_views - a.live_views)
      .slice(0, 12);
    const highQuality = [...dayCreatives]
      .filter((item) => item.quality_score > 0)
      .sort((a, b) => b.quality_score - a.quality_score)
      .slice(0, 12)
      .map((item) => ({ ...item, quality_reason: qualityReasonFromCreative(item) }));
    material_days[rollup.date] = {
      date: rollup.date,
      summary: {
        store_id: DEFAULT_STORE_ID,
        store_name: DEFAULT_STORE_NAME,
        total_materials: dayCreatives.length,
        same_day_posted_count: sameDayPosted.length,
        delivering_count: delivering.length,
        high_quality_count: highQuality.length,
        in_queue_count: Math.max(0, dayCreatives.length - delivering.length),
        total_cost_usd: Number(dayCreatives.reduce((sum, item) => sum + item.cost_usd, 0).toFixed(2)),
        total_cost_cny: Number(dayCreatives.reduce((sum, item) => sum + item.cost_cny, 0).toFixed(2)),
        total_gmv_usd: Number(dayCreatives.reduce((sum, item) => sum + item.gmv_usd, 0).toFixed(2)),
        total_gmv_cny: Number(dayCreatives.reduce((sum, item) => sum + item.gmv_cny, 0).toFixed(2)),
        total_impressions: dayCreatives.reduce((sum, item) => sum + item.impressions, 0),
        total_clicks: dayCreatives.reduce((sum, item) => sum + item.clicks, 0),
      },
      same_day_posted: sameDayPosted,
      delivering,
      high_quality: highQuality,
      all_materials_top: [...dayCreatives].sort((a, b) => b.cost_cny - a.cost_cny || b.quality_score - a.quality_score),
    };
  });

  const availableDates = [...new Set([...sessions.map((item) => item.date), ...adCreatives.map((item) => item.report_date)].filter(Boolean))].sort();
  return {
    meta: {
      title: "宠物用品直播看板",
      generated_at: new Date().toISOString(),
      last_updated_at: new Date().toLocaleString("zh-CN", { hour12: false }),
      date_range: { start: availableDates[0] || "", end: availableDates[availableDates.length - 1] || "" },
      stores: [
        {
          store_id: DEFAULT_STORE_ID,
          store_name: DEFAULT_STORE_NAME,
          country_id: DEFAULT_COUNTRY_ID,
          country_name: DEFAULT_COUNTRY_NAME,
          last_updated_at: new Date().toLocaleString("zh-CN", { hour12: false }),
        },
      ],
      countries: [{ country_id: DEFAULT_COUNTRY_ID, country_name: DEFAULT_COUNTRY_NAME }],
      available_dates: availableDates,
      timeliness_definition: "当前按每小时GMV折算人民币作为直播时效。",
      quality_definition: "优质素材按 CTR、LIVE views、商品点击、ROI 综合评分排序。",
      rate_standards: {
        room_entry_rate: 12,
        product_impression_rate: 900,
        product_click_rate: 6,
        ctor_rate: 6,
        follow_rate: 1.5,
      },
      currency_definition: {
        live_export_currency: "PHP",
        ad_export_currency: "USD",
        cny_display_currency: "CNY",
        fx_date: new Date().toISOString().slice(0, 10),
        usd_to_cny: EXCHANGE_RATES.USD_TO_CNY,
        php_to_cny: EXCHANGE_RATES.PHP_TO_CNY,
      },
    },
    sessions,
    daily_rollups,
    material_days,
  };
}

async function buildDatasetFromExcelFiles(files) {
  const xlsxFiles = files.filter((file) => /\.xlsx$/i.test(file.name));
  const liveFile = xlsxFiles.find((file) => !file.name.includes("广告"));
  const adFiles = xlsxFiles.filter((file) => file.name.includes("广告"));
  if (!liveFile) throw new Error("缺少直播数据文件");
  if (!adFiles.length) throw new Error("缺少广告数据文件");
  const livePayload = await parseXlsxFile(liveFile);
  const adPayloads = await Promise.all(
    adFiles.map(async (file) => {
      const payload = await parseXlsxFile(file);
      const match = file.name.match(/(\d{2})(\d{2})/);
      if (!match) throw new Error(`无法从文件名识别广告日期：${file.name}`);
      return { reportDate: `2026-${match[1]}-${match[2]}`, rows: payload.rows };
    })
  );
  return buildDatasetFromExcelRows(livePayload.rows, adPayloads.sort((a, b) => a.reportDate.localeCompare(b.reportDate)));
}

function getRate(session, label) {
  const item = safeArray(session.core_rates).find((row) => row.label === label);
  return safeNumber(item?.value, 0) / 100;
}

function getDimension(session, label) {
  const item = safeArray(session.five_dimensions).find((row) => row.label === label);
  return safeNumber(item?.value, 0);
}

function getDetailMetric(session, label) {
  return safeNumber(session.detail_metrics?.[label], 0);
}

function getSelectionRange() {
  if (state.period === "day") return { start: state.toDate, end: state.toDate };
  if (state.period === "week") return { start: weekStart(state.toDate), end: weekEnd(state.toDate) };
  if (state.period === "month") return { start: monthStart(state.toDate), end: monthEnd(state.toDate) };
  return { start: state.fromDate, end: state.toDate };
}

function shiftPeriod(range, kind) {
  if (kind === "day") return { start: addDays(range.start, -1), end: addDays(range.end, -1) };
  if (kind === "week") return { start: addDays(range.start, -7), end: addDays(range.end, -7) };
  if (kind === "month") {
    const start = toDate(range.start);
    const end = toDate(range.end);
    start.setMonth(start.getMonth() - 1);
    end.setMonth(end.getMonth() - 1);
    return {
      start: new Date(start.getFullYear(), start.getMonth(), 1).toISOString().slice(0, 10),
      end: new Date(end.getFullYear(), end.getMonth() + 1, 0).toISOString().slice(0, 10),
    };
  }
  const span = Math.max(1, Math.round((toDate(range.end) - toDate(range.start)) / 86400000) + 1);
  return { start: addDays(range.start, -span), end: addDays(range.start, -1) };
}

function filterByDate(rows, key, range) {
  return rows.filter((row) => row[key] >= range.start && row[key] <= range.end);
}

function getScopedStores() {
  const stores = safeArray(activeData.meta?.stores);
  if (!state.countryId || state.countryId === "all") return stores;
  return stores.filter((store) => store.country_id === state.countryId);
}

function currentStore() {
  return safeArray(activeData.meta?.stores).find((store) => store.store_id === state.storeId) || null;
}

function getStoreSessions(storeId) {
  return safeArray(activeData.sessions).filter((row) => row.store_id === storeId);
}

function getStoreRollups(storeId) {
  return safeArray(activeData.daily_rollups).filter((row) => row.store_id === storeId);
}

function getStoreMaterialDays(storeId) {
  return Object.values(activeData.material_days || {}).filter((row) => row.summary?.store_id === storeId);
}

function buildDailyRows(storeId) {
  const rollups = getStoreRollups(storeId);
  const sessions = getStoreSessions(storeId);
  return rollups
    .map((rollup) => {
      const daySessions = sessions.filter((session) => session.date === rollup.date);
      const liveHours = daySessions.reduce((sum, session) => sum + safeNumber(session.duration_hours, 0), 0);
      const viewCount = daySessions.reduce((sum, session) => sum + getDimension(session, "观看次数"), 0);
      const liveImpressionCount = daySessions.reduce((sum, session) => sum + getDimension(session, "直播曝光"), 0);
      const productClickCount = daySessions.reduce((sum, session) => sum + getDimension(session, "商品点击"), 0);
      const followCount = daySessions.reduce((sum, session) => sum + getDimension(session, "新粉数"), 0);
      const customerCount = daySessions.reduce((sum, session) => sum + getDetailMetric(session, "客户数"), 0);
      const orderCount = daySessions.reduce((sum, session) => sum + getDetailMetric(session, "归因订单数"), 0);
      const itemCount = daySessions.reduce((sum, session) => sum + getDetailMetric(session, "归因SKU订单数"), 0);
      const avgWatchWeighted = daySessions.reduce(
        (sum, session) => sum + getDetailMetric(session, "平均观看时长") * Math.max(1, getDimension(session, "观看次数")),
        0
      );
      const avgOrderAmountCNY = orderCount > 0 ? safeDivide(safeNumber(rollup.live_gmv_cny, 0), orderCount) : 0;
      const avgOrderAmountPHP = orderCount > 0 ? safeDivide(safeNumber(rollup.live_gmv_php, 0), orderCount) : 0;
      const productExposureRate = daySessions.length
        ? daySessions.reduce((sum, session) => sum + getRate(session, "商品曝光率") * getDimension(session, "观看次数"), 0) /
          Math.max(1, viewCount)
        : 0;
      const productImpressionCount = viewCount * productExposureRate;
      const avgWatchDurationSeconds = safeDivide(avgWatchWeighted, viewCount || daySessions.length);
      return {
        date: rollup.date,
        liveSessionCount: safeNumber(rollup.session_count, 0),
        GMV_PHP: safeNumber(rollup.live_gmv_php, 0),
        GMV_CNY: safeNumber(rollup.live_gmv_cny, 0),
        orderCount,
        itemCount,
        customerCount,
        avgOrderAmount_PHP: avgOrderAmountPHP,
        avgOrderAmount_CNY: avgOrderAmountCNY,
        liveHours,
        timeliness: liveHours > 0 ? safeDivide(safeNumber(rollup.live_gmv_cny, 0), liveHours) : safeNumber(rollup.avg_timeliness_cny, 0),
        liveImpressionCount,
        viewCount,
        productImpressionCount,
        productClickCount,
        followCount,
        avgWatchDurationSeconds,
        liveAdCost_PHP: safeNumber(rollup.live_ad_cost_php, 0),
        liveAdCost_CNY: safeNumber(rollup.live_ad_cost_cny, 0),
        liveAdGMV_PHP: safeNumber(rollup.live_ad_gmv_php, 0),
        liveAdGMV_CNY: safeNumber(rollup.live_ad_gmv_cny, 0),
        liveAdROI: safeNumber(rollup.live_roi, 0),
        shortVideoSpendShare: safeNumber(rollup.short_video_spend_share, 0),
        adCost_USD: safeNumber(rollup.material_cost_usd, 0),
        adCost_CNY: safeNumber(rollup.material_cost_cny, 0),
        grossRevenue_USD: safeNumber(rollup.material_gmv_usd, 0),
        grossRevenue_CNY: safeNumber(rollup.material_gmv_cny, 0),
        activeCreativeCount: safeNumber(rollup.delivering_material_count, 0),
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((row) => ({
      ...row,
      entryRate: safeDivide(row.viewCount, row.liveImpressionCount),
      productExposureRate: safeDivide(row.productImpressionCount, row.viewCount),
      productClickRate: safeDivide(row.productClickCount, row.productImpressionCount),
      conversionRate: safeDivide(row.orderCount, row.productClickCount),
      followRate: safeDivide(row.followCount, row.viewCount),
    }));
}

function normalizeCreative(row, qualitySource = "") {
  return {
    videoId: String(row.video_id || ""),
    videoTitle: row.title || "暂无标题",
    status: row.status || "暂无数据",
    creativeType: row.creative_type || "暂无数据",
    postedAt: row.posted_at || "",
    postedDate: row.posted_date || "",
    dataDate: row.report_date || "",
    liveAdsImpressions: safeNumber(row.impressions, 0),
    adCost_USD: safeNumber(row.cost_usd, 0),
    adCost_CNY: safeNumber(row.cost_cny, 0),
    liveAdsClicks: safeNumber(row.clicks, 0),
    CTR: safeNumber(row.ctr, 0) / 100,
    skuOrders: safeNumber(row.orders, 0),
    grossRevenue_USD: safeNumber(row.gmv_usd, 0),
    grossRevenue_CNY: safeNumber(row.gmv_cny, 0),
    ROI: safeNumber(row.roi, 0),
    liveViews: safeNumber(row.live_views, 0),
    liveProductClicks: safeNumber(row.live_product_clicks, 0),
    avgLiveViewDuration: 0,
    liveFollows: safeNumber(row.live_follows, 0),
    qualityScore: safeNumber(row.quality_score, 0),
    qualitySource,
    qualityReason: row.quality_reason || "",
  };
}

function buildCreatives(storeId) {
  const materialDays = getStoreMaterialDays(storeId);
  const creativeMap = new Map();
  materialDays.forEach((day) => {
    [
      ["same_day_posted", "sameDay"],
      ["delivering", "delivering"],
      ["high_quality", "highQuality"],
      ["all_materials_top", "top"],
    ].forEach(([key, source]) => {
      safeArray(day[key]).forEach((item) => {
        const normalized = normalizeCreative(item, source);
        const mapKey = `${normalized.dataDate}-${normalized.videoId}`;
        const existing = creativeMap.get(mapKey);
        if (!existing || normalized.qualityScore > existing.qualityScore || normalized.adCost_CNY > existing.adCost_CNY) {
          creativeMap.set(mapKey, normalized);
        }
      });
    });
  });
  return [...creativeMap.values()].sort((a, b) => a.dataDate.localeCompare(b.dataDate));
}

function summarizeDailyRows(rows) {
  const summary = rows.reduce(
    (acc, row) => {
      acc.GMV_PHP += row.GMV_PHP;
      acc.GMV_CNY += row.GMV_CNY;
      acc.orderCount += row.orderCount;
      acc.itemCount += row.itemCount;
      acc.customerCount += row.customerCount;
      acc.liveHours += row.liveHours;
      acc.liveImpressionCount += row.liveImpressionCount;
      acc.viewCount += row.viewCount;
      acc.productImpressionCount += row.productImpressionCount;
      acc.productClickCount += row.productClickCount;
      acc.followCount += row.followCount;
      acc.avgWatchWeighted += row.avgWatchDurationSeconds * Math.max(1, row.viewCount);
      acc.liveAdCost_PHP += row.liveAdCost_PHP;
      acc.liveAdCost_CNY += row.liveAdCost_CNY;
      acc.liveAdGMV_PHP += row.liveAdGMV_PHP;
      acc.liveAdGMV_CNY += row.liveAdGMV_CNY;
      acc.adCost_USD += row.adCost_USD;
      acc.adCost_CNY += row.adCost_CNY;
      acc.grossRevenue_USD += row.grossRevenue_USD;
      acc.grossRevenue_CNY += row.grossRevenue_CNY;
      return acc;
    },
    {
      GMV_PHP: 0,
      GMV_CNY: 0,
      orderCount: 0,
      itemCount: 0,
      customerCount: 0,
      liveHours: 0,
      liveImpressionCount: 0,
      viewCount: 0,
      productImpressionCount: 0,
      productClickCount: 0,
      followCount: 0,
      avgWatchWeighted: 0,
      liveAdCost_PHP: 0,
      liveAdCost_CNY: 0,
      liveAdGMV_PHP: 0,
      liveAdGMV_CNY: 0,
      adCost_USD: 0,
      adCost_CNY: 0,
      grossRevenue_USD: 0,
      grossRevenue_CNY: 0,
    }
  );
  summary.avgOrderAmount_PHP = safeDivide(summary.GMV_PHP, summary.orderCount);
  summary.avgOrderAmount_CNY = safeDivide(summary.GMV_CNY, summary.orderCount);
  summary.timeliness = safeDivide(summary.GMV_CNY, summary.liveHours);
  summary.entryRate = safeDivide(summary.viewCount, summary.liveImpressionCount);
  summary.productExposureRate = safeDivide(summary.productImpressionCount, summary.viewCount);
  summary.productClickRate = safeDivide(summary.productClickCount, summary.productImpressionCount);
  summary.conversionRate = safeDivide(summary.orderCount, summary.productClickCount);
  summary.followRate = safeDivide(summary.followCount, summary.viewCount);
  summary.avgWatchDurationSeconds = safeDivide(summary.avgWatchWeighted, summary.viewCount || rows.length);
  summary.liveAdROI = safeDivide(summary.liveAdGMV_CNY, summary.liveAdCost_CNY);
  summary.shortVideoSpendShare = safeDivide(summary.adCost_CNY, summary.liveAdCost_CNY);
  summary.adExportROI = safeDivide(summary.grossRevenue_USD, summary.adCost_USD);
  return summary;
}

function getCurrentPeriodData() {
  const range = getSelectionRange();
  const daily = filterByDate(buildDailyRows(state.storeId), "date", range);
  let creatives = filterByDate(buildCreatives(state.storeId), "dataDate", range);
  if (state.videoIdQuery.trim()) {
    const query = state.videoIdQuery.trim().toLowerCase();
    creatives = creatives.filter((item) => item.videoId.toLowerCase().includes(query));
  }
  return { range, daily, creatives, summary: summarizeDailyRows(daily) };
}

function getPreviousPeriodData() {
  const range = shiftPeriod(getSelectionRange(), state.period);
  const daily = filterByDate(buildDailyRows(state.storeId), "date", range);
  const creatives = filterByDate(buildCreatives(state.storeId), "dataDate", range);
  return { range, daily, creatives, summary: summarizeDailyRows(daily) };
}

function calculateMoM(current, previous) {
  const currentValue = safeNumber(current, 0);
  const previousValue = safeNumber(previous, 0);
  const delta = currentValue - previousValue;
  return {
    current: currentValue,
    previous: previousValue,
    delta,
    deltaRate: previousValue === 0 ? null : delta / previousValue,
    status: delta > 0 ? "上升" : delta < 0 ? "下降" : "持平",
  };
}

function getDeltaClass(delta) {
  if (delta > 0) return "up";
  if (delta < 0) return "down";
  return "flat";
}

function formatDelta(value, type) {
  if (!Number.isFinite(value)) return "暂无数据";
  if (type === "currency") return `${value > 0 ? "+" : value < 0 ? "-" : ""}${formatCNY(Math.abs(value))}`;
  if (type === "percent") return `${value > 0 ? "+" : value < 0 ? "-" : ""}${formatPercent(Math.abs(value))}`;
  if (type === "hours") return `${value > 0 ? "+" : value < 0 ? "-" : ""}${formatHours(Math.abs(value))}`;
  if (type === "seconds") return `${value > 0 ? "+" : value < 0 ? "-" : ""}${formatSeconds(Math.abs(value))}`;
  if (type === "ratio") return `${value > 0 ? "+" : value < 0 ? "-" : ""}${formatRatio(Math.abs(value))}`;
  return `${value > 0 ? "+" : value < 0 ? "-" : ""}${formatNumber(Math.abs(value), 0)}`;
}

function formatDeltaRate(value) {
  return value === null ? "暂无数据" : `${value > 0 ? "+" : value < 0 ? "-" : ""}${formatPercent(Math.abs(value))}`;
}

function formatByType(value, type) {
  if (type === "currency") return formatCNY(value);
  if (type === "percent") return formatPercent(value);
  if (type === "hours") return formatHours(value);
  if (type === "seconds") return formatSeconds(value);
  if (type === "ratio") return formatRatio(value);
  if (type === "quality") return value >= 55 ? "优秀" : value >= 45 ? "良好" : "待提升";
  return formatNumber(value, 0);
}

function classifyRate(current, kind) {
  const thresholds = {
    entryRate: 0.12,
    productExposureRate: 9,
    productClickRate: 0.06,
    conversionRate: 0.06,
  };
  const threshold = thresholds[kind] || 0;
  if (current >= threshold) return "正常";
  if (current >= threshold * 0.8) return "风险";
  return "异常";
}

function buildTrendPoints(rows, metricKey) {
  if (state.period === "day" || state.period === "custom") {
    return rows.map((row) => ({ label: formatDateShort(row.date), rawLabel: row.date, value: safeNumber(row[metricKey], 0) }));
  }
  const buckets = new Map();
  rows.forEach((row) => {
    const label = state.period === "week" ? `${weekStart(row.date)} 周` : `${row.date.slice(0, 7)} 月`;
    if (!buckets.has(label)) buckets.set(label, []);
    buckets.get(label).push(row);
  });
  return [...buckets.entries()].map(([label, group]) => {
    const summary = summarizeDailyRows(group);
    return {
      label: state.period === "week" ? label.replace(" 周", "") : label.replace(" 月", ""),
      rawLabel: label,
      value: safeNumber(summary[metricKey], 0),
    };
  });
}

function renderMiniSparkline(points, type, id) {
  if (!points.length) return `<div class="mini-trend-empty">暂无趋势</div>`;
  const width = 260;
  const height = 62;
  const maxValue = Math.max(...points.map((point) => point.value), 1);
  const minValue = Math.min(...points.map((point) => point.value), 0);
  const range = maxValue - minValue || 1;
  const stepX = points.length === 1 ? 0 : (width - 16) / (points.length - 1);
  const path = points
    .map((point, index) => {
      const x = 8 + stepX * index;
      const y = height - 10 - ((point.value - minValue) / range) * (height - 18);
      return `${index === 0 ? "M" : "L"}${x},${y}`;
    })
    .join(" ");
  const area = `${path} L${8 + stepX * (points.length - 1)},${height - 10} L8,${height - 10} Z`;
  const last = points.at(-1);
  const first = points[0];
  const delta = safeNumber(last?.value, 0) - safeNumber(first?.value, 0);
  const tone = delta > 0 ? "#15803d" : delta < 0 ? "#c2410c" : "#b45309";
  return `
    <div class="mini-trend">
      <div class="mini-trend-head">
        <span>周期走势</span>
        <strong style="color:${tone}">${formatByType(last?.value || 0, type)}</strong>
      </div>
      <svg viewBox="0 0 ${width} ${height}" class="mini-trend-svg" aria-hidden="true">
        <defs>
          <linearGradient id="mini-fill-${id}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="rgba(217,119,6,0.22)" />
            <stop offset="100%" stop-color="rgba(217,119,6,0.02)" />
          </linearGradient>
        </defs>
        <path d="${area}" fill="url(#mini-fill-${id})"></path>
        <path d="${path}" fill="none" stroke="${tone}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"></path>
      </svg>
      <div class="mini-trend-foot">
        <span>${points[0]?.label || "-"}</span>
        <span>${points.at(-1)?.label || "-"}</span>
      </div>
    </div>
  `;
}

function renderOverview(current, previous) {
  const metrics = [
    { label: "GMV_CNY", key: "GMV_CNY", type: "currency" },
    { label: "直播时长", key: "liveHours", type: "hours" },
    { label: "时效", key: "timeliness", type: "currency" },
    { label: "平均订单金额_CNY", key: "avgOrderAmount_CNY", type: "currency" },
    { label: "广告归因GMV_CNY", key: "liveAdGMV_CNY", type: "currency" },
    { label: "广告花费_CNY", key: "liveAdCost_CNY", type: "currency" },
    { label: "广告 ROI", key: "liveAdROI", type: "ratio" },
    { label: "短引占比", key: "shortVideoSpendShare", type: "percent" },
  ];
  document.getElementById("overview-grid").innerHTML = metrics
    .map((metric) => {
      const mom = calculateMoM(current[metric.key], previous[metric.key]);
      return `
        <article class="metric-card">
          <div class="metric-label">${metric.label}</div>
          <div class="metric-value">${formatByType(mom.current, metric.type)}</div>
          <div class="metric-meta">
            <span>上周期 ${formatByType(mom.previous, metric.type)}</span>
            <span class="${getDeltaClass(mom.delta)}">${formatDelta(mom.delta, metric.type)}</span>
          </div>
          <div class="metric-subtext">环比率 ${formatDeltaRate(mom.deltaRate)}</div>
        </article>
      `;
    })
    .join("");
}

function calculateFiveDimensionFourRate(current, previous) {
  const dimensions = [
    { key: "traffic", title: "流量维度", mainKey: "viewCount", mainLabel: "观看次数", mainType: "number", compare: calculateMoM(current.viewCount, previous.viewCount), metrics: [
      { label: "直播曝光次数", value: current.liveImpressionCount, type: "number" },
      { label: "观看次数", value: current.viewCount, type: "number" },
      { label: "观看点击率", value: current.entryRate, type: "percent" },
    ]},
    { key: "handoff", title: "承接维度", mainKey: "avgWatchDurationSeconds", mainLabel: "平均观看时长", mainType: "seconds", compare: calculateMoM(current.avgWatchDurationSeconds, previous.avgWatchDurationSeconds), metrics: [
      { label: "平均观看时长", value: current.avgWatchDurationSeconds, type: "seconds" },
      { label: "直播时长", value: current.liveHours, type: "hours" },
      { label: "观看质量", value: current.avgWatchDurationSeconds, type: "quality" },
    ]},
    { key: "product", title: "商品维度", mainKey: "productExposureRate", mainLabel: "商品曝光率", mainType: "percent", compare: calculateMoM(current.productExposureRate, previous.productExposureRate), metrics: [
      { label: "商品曝光次数", value: current.productImpressionCount, type: "number" },
      { label: "商品点击量", value: current.productClickCount, type: "number" },
      { label: "商品曝光率", value: current.productExposureRate, type: "percent" },
      { label: "商品点击率", value: current.productClickRate, type: "percent" },
    ]},
    { key: "conversion", title: "成交维度", mainKey: "GMV_CNY", mainLabel: "归因GMV_CNY", mainType: "currency", compare: calculateMoM(current.GMV_CNY, previous.GMV_CNY), metrics: [
      { label: "归因订单数", value: current.orderCount, type: "number" },
      { label: "成交件数", value: current.itemCount, type: "number" },
      { label: "客户数", value: current.customerCount, type: "number" },
      { label: "平均订单金额_CNY", value: current.avgOrderAmount_CNY, type: "currency" },
    ]},
    { key: "delivery", title: "投放维度", mainKey: "liveAdCost_CNY", mainLabel: "广告花费_CNY", mainType: "currency", compare: calculateMoM(current.liveAdCost_CNY, previous.liveAdCost_CNY), metrics: [
      { label: "广告花费_CNY", value: current.liveAdCost_CNY, type: "currency" },
      { label: "广告GMV_CNY", value: current.liveAdGMV_CNY, type: "currency" },
      { label: "短引占比", value: current.shortVideoSpendShare, type: "percent" },
    ]},
  ];

  const rates = [
    { title: "观看点击率", key: "entryRate", current: current.entryRate, previous: previous.entryRate, benchmark: ">12%" },
    { title: "商品曝光率", key: "productExposureRate", current: current.productExposureRate, previous: previous.productExposureRate, benchmark: ">900%" },
    { title: "商品点击率", key: "productClickRate", current: current.productClickRate, previous: previous.productClickRate, benchmark: ">6%" },
    { title: "点击成交转化率", key: "conversionRate", current: current.conversionRate, previous: previous.conversionRate, benchmark: ">6%" },
  ].map((item) => ({ ...item, type: "percent", status: classifyRate(item.current, item.key), mom: calculateMoM(item.current, item.previous) }));

  return { dimensions, rates };
}

function renderFiveDimensionFourRate(currentData, previousData) {
  const { dimensions, rates } = calculateFiveDimensionFourRate(currentData.summary, previousData.summary);
  const rateFormulas = {
    entryRate: "观看次数 / 直播曝光次数",
    productExposureRate: "商品曝光次数 / 观看次数",
    productClickRate: "商品点击量 / 商品曝光次数",
    conversionRate: "归因订单数 / 商品点击量",
  };
  document.getElementById("dimension-grid").innerHTML = dimensions.map((dimension) => {
    const points = buildTrendPoints(currentData.daily, dimension.mainKey);
    return `
      <article class="dimension-card">
        <header>
          <div><div class="dimension-title">${dimension.title}</div><div class="dimension-copy">${dimension.mainLabel}</div></div>
          <span class="state-chip ${getDeltaClass(dimension.compare.delta)}">${dimension.compare.status}</span>
        </header>
        <div class="dimension-main">${formatByType(dimension.compare.current, dimension.mainType)}</div>
        <div class="dimension-compare">
          <span>上周期 ${formatByType(dimension.compare.previous, dimension.mainType)}</span>
          <span class="${getDeltaClass(dimension.compare.delta)}">${formatDelta(dimension.compare.delta, dimension.mainType)}</span>
        </div>
        <div class="metric-subtext">环比率 ${formatDeltaRate(dimension.compare.deltaRate)}</div>
        ${renderMiniSparkline(points, dimension.mainType, `dim-${dimension.key}`)}
        <div class="dimension-stats">
          ${dimension.metrics.map((metric) => `<div><span>${metric.label}</span><strong>${formatByType(metric.value, metric.type)}</strong></div>`).join("")}
        </div>
      </article>
    `;
  }).join("");

  document.getElementById("rate-grid").innerHTML = rates.map((rate) => {
    const points = buildTrendPoints(currentData.daily, rate.key);
    return `
      <article class="rate-card">
        <header>
          <div>
            <div class="rate-title">${rate.title}</div>
            <div class="rate-formula">${rateFormulas[rate.key] || ""}</div>
          </div>
          <span class="state-chip ${rate.status === "正常" ? "normal" : rate.status === "风险" ? "risk" : "abnormal"}">${rate.status}</span>
        </header>
        <div class="rate-main">${formatPercent(rate.current)}</div>
        <div class="rate-compare">
          <span>上周期 ${formatPercent(rate.previous)}</span>
          <span class="${getDeltaClass(rate.mom.delta)}">${formatDelta(rate.mom.delta, "percent")}</span>
        </div>
        <div class="metric-subtext">环比率 ${formatDeltaRate(rate.mom.deltaRate)} · 阈值 ${rate.benchmark}</div>
        ${renderMiniSparkline(points, "percent", `rate-${rate.key}`)}
        <div class="rate-stats">
          <div><span>当前率</span><strong>${formatPercent(rate.current)}</strong></div>
          <div><span>上周期率</span><strong>${formatPercent(rate.previous)}</strong></div>
          <div><span>环比差值</span><strong>${formatDelta(rate.mom.delta, "percent")}</strong></div>
          <div><span>环比率</span><strong>${formatDeltaRate(rate.mom.deltaRate)}</strong></div>
        </div>
      </article>
    `;
  }).join("");
}

function formatAxisValue(value, type) {
  if (type === "currency") return `¥${formatNumber(value, 0)}`;
  if (type === "percent") return `${formatNumber(value * 100, 0)}%`;
  return formatNumber(value, 0);
}

function renderTrend(currentData) {
  const metric = trendMetricOptions.find((item) => item.key === state.trendMetric) || trendMetricOptions[0];
  const points = buildTrendPoints(currentData.daily, metric.key);
  document.getElementById("trend-title").textContent = metric.label;
  if (state.selectedTrendPointIndex === null || state.selectedTrendPointIndex >= points.length) {
    state.selectedTrendPointIndex = points.length ? points.length - 1 : null;
  }
  const activePoint = points[state.selectedTrendPointIndex] || points.at(-1) || { value: 0 };
  document.getElementById("trend-current-value").textContent = formatByType(activePoint.value, metric.type);
  document.getElementById("trend-legend").textContent = `${points.length} 个周期点`;
  const svg = document.getElementById("trend-chart");
  if (!points.length) {
    svg.innerHTML = `<text x="50%" y="50%" text-anchor="middle" fill="#67707a" font-size="16">当前筛选范围暂无趋势数据</text>`;
    return;
  }
  const width = 920;
  const height = 320;
  const padding = { top: 28, right: 26, bottom: 48, left: 60 };
  const maxValue = Math.max(...points.map((point) => point.value), 1);
  const minValue = Math.min(...points.map((point) => point.value), 0);
  const range = maxValue - minValue || 1;
  const stepX = points.length === 1 ? 0 : (width - padding.left - padding.right) / (points.length - 1);
  const path = points.map((point, index) => {
    const x = padding.left + stepX * index;
    const y = height - padding.bottom - ((point.value - minValue) / range) * (height - padding.top - padding.bottom);
    return `${index === 0 ? "M" : "L"}${x},${y}`;
  }).join(" ");
  const area = `${path} L${padding.left + stepX * (points.length - 1)},${height - padding.bottom} L${padding.left},${height - padding.bottom} Z`;
  const guides = [0,1,2,3,4].map((tick) => {
    const y = padding.top + ((height - padding.top - padding.bottom) / 4) * tick;
    const v = maxValue - (range / 4) * tick;
    return `<line x1="${padding.left}" y1="${y}" x2="${width - padding.right}" y2="${y}" stroke="rgba(31,41,51,0.09)" /><text x="${padding.left - 10}" y="${y + 4}" text-anchor="end" fill="#67707a" font-size="11">${formatAxisValue(v, metric.type)}</text>`;
  }).join("");
  const circles = points.map((point, index) => {
    const x = padding.left + stepX * index;
    const y = height - padding.bottom - ((point.value - minValue) / range) * (height - padding.top - padding.bottom);
    const active = index === state.selectedTrendPointIndex;
    return `<circle class="trend-point" data-index="${index}" cx="${x}" cy="${y}" r="${active ? 7 : 5}" fill="${active ? "#0f766e" : "#c96f2d"}" stroke="#ffffff" stroke-width="2" /><text x="${x}" y="${height - 18}" text-anchor="middle" fill="#67707a" font-size="12">${point.label}</text>`;
  }).join("");
  svg.innerHTML = `<defs><linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="rgba(201,111,45,0.28)" /><stop offset="100%" stop-color="rgba(201,111,45,0.02)" /></linearGradient></defs>${guides}<path d="${area}" fill="url(#trend-fill)"></path><path d="${path}" fill="none" stroke="#c96f2d" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"></path>${circles}`;
  document.getElementById("trend-point-detail").textContent = `${activePoint.rawLabel || activePoint.label} · ${metric.label} ${formatByType(activePoint.value, metric.type)}`;
  svg.querySelectorAll(".trend-point").forEach((node) => {
    node.style.cursor = "pointer";
    node.addEventListener("click", () => {
      state.selectedTrendPointIndex = safeNumber(node.dataset.index, 0);
      renderTrend(currentData);
    });
  });
}

function renderLiveDetailTable(currentData) {
  const rows = [...currentData.daily].sort((a, b) => (state.liveSortAsc ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)));
  const table = document.getElementById("live-detail-table");
  if (!rows.length) {
    table.innerHTML = `<tbody><tr><td class="empty-state">当前筛选范围暂无直播明细</td></tr></tbody>`;
    return;
  }
  table.innerHTML = `
    <thead><tr><th>日期</th><th>直播场次数</th><th>GMV_PHP</th><th>GMV_CNY</th><th>订单数</th><th>成交件数</th><th>客户数</th><th>平均订单金额_PHP</th><th>平均订单金额_CNY</th><th>直播时长</th><th>直播曝光次数</th><th>观看次数</th><th>观看点击率</th><th>商品曝光次数</th><th>商品点击量</th><th>商品点击率</th><th>点击成交转化率</th><th>广告成本_PHP</th><th>广告成本_CNY</th><th>广告GMV_PHP</th><th>广告GMV_CNY</th><th>广告 ROI</th></tr></thead>
    <tbody>
      ${rows.map((row) => `
        <tr>
          <td class="mono">${row.date}</td><td>${formatNumber(row.liveSessionCount, 0)}</td><td>${formatPHP(row.GMV_PHP)}</td><td>${formatCNY(row.GMV_CNY)}</td>
          <td>${formatNumber(row.orderCount, 0)}</td><td>${formatNumber(row.itemCount, 0)}</td><td>${formatNumber(row.customerCount, 0)}</td>
          <td>${formatPHP(row.avgOrderAmount_PHP)}</td><td>${formatCNY(row.avgOrderAmount_CNY)}</td><td>${formatHours(row.liveHours)}</td>
          <td>${formatNumber(row.liveImpressionCount, 0)}</td><td>${formatNumber(row.viewCount, 0)}</td><td>${formatPercent(row.entryRate)}</td>
          <td>${formatNumber(row.productImpressionCount, 0)}</td><td>${formatNumber(row.productClickCount, 0)}</td><td>${formatPercent(row.productClickRate)}</td>
          <td>${formatPercent(row.conversionRate)}</td><td>${formatPHP(row.liveAdCost_PHP)}</td><td>${formatCNY(row.liveAdCost_CNY)}</td>
          <td>${formatPHP(row.liveAdGMV_PHP)}</td><td>${formatCNY(row.liveAdGMV_CNY)}</td><td>${row.liveAdCost_CNY > 0 ? formatRatio(row.liveAdROI) : "暂无数据"}</td>
        </tr>
      `).join("")}
    </tbody>
  `;
}

function diagnoseCreativeProblem(row) {
  if (row.adCost_CNY >= 10 && row.liveViews === 0) return { label: "有消耗无进房", severity: 100, suggestion: "暂停素材，优先重做封面和开头钩子。" };
  if (row.adCost_CNY >= 10 && row.liveViews > 0 && row.liveProductClicks === 0) return { label: "有观看无点击", severity: 90, suggestion: "优化商品卖点表达、挂车提醒和行动号召。" };
  if (row.CTR > 0 && row.CTR < 0.015 && row.adCost_CNY >= 5) return { label: "CTR 偏低", severity: 75, suggestion: "更换首图、标题和定向人群。" };
  if (row.liveProductClicks >= 2 && row.ROI === 0) return { label: "有点击未回传成交", severity: 60, suggestion: "继续观察下单链路，同时排查商品页和优惠机制。" };
  if (row.ROI >= 2 || row.qualitySource === "highQuality") return { label: "可放量验证", severity: 10, suggestion: "可小幅提预算验证放量上限。" };
  return { label: "样本不足", severity: 30, suggestion: "先保留低预算，继续积累观看和点击数据。" };
}

function evaluateCreativeAction(row) {
  if (row.ROI >= 2 || (row.liveProductClicks >= 2 && row.CTR >= 0.02)) return { action: "建议放量", reason: "已有较好的点击或回传表现，可优先加预算验证放量空间。" };
  if (row.adCost_CNY >= 10 && row.liveViews === 0) return { action: "建议暂停", reason: "已有消耗但没有观看进入，建议先停投排查素材吸引力。" };
  if (row.adCost_CNY >= 10 && row.liveViews > 0 && row.liveProductClicks === 0) return { action: "建议停投换素材", reason: "能带来观看但没有商品点击，建议重做封面和卖点表达。" };
  if (row.liveProductClicks >= 1) return { action: "建议保留观察", reason: "已有点击反馈，可继续小预算观察后链路和成交回传。" };
  return { action: "建议低预算测试", reason: "当前样本偏少，先控制预算继续收集观看和点击信号。" };
}

function getSortedCreatives(creatives) {
  const rows = [...creatives];
  if (state.creativeSort === "costDesc") return rows.sort((a, b) => b.adCost_CNY - a.adCost_CNY);
  if (state.creativeSort === "revenueDesc") return rows.sort((a, b) => b.grossRevenue_CNY - a.grossRevenue_CNY);
  if (state.creativeSort === "clickDesc") return rows.sort((a, b) => b.liveProductClicks - a.liveProductClicks || b.liveViews - a.liveViews);
  if (state.creativeSort === "viewDesc") return rows.sort((a, b) => b.liveViews - a.liveViews || b.liveProductClicks - a.liveProductClicks);
  if (state.creativeSort === "ctrDesc") return rows.sort((a, b) => b.CTR - a.CTR || b.liveViews - a.liveViews);
  if (state.creativeSort === "problemDesc") return rows.sort((a, b) => (b.problem?.severity || 0) - (a.problem?.severity || 0) || b.adCost_CNY - a.adCost_CNY);
  if (state.creativeSort === "lowRoiHighCost") return rows.sort((a, b) => (((b.ROI < 1 ? 100000 : 0) + b.adCost_CNY - b.ROI * 10) - ((a.ROI < 1 ? 100000 : 0) + a.adCost_CNY - a.ROI * 10)));
  return rows.sort((a, b) => b.ROI - a.ROI || b.grossRevenue_CNY - a.grossRevenue_CNY);
}

function renderRankList(rows, riskMode) {
  if (!rows.length) return `<div class="empty-state">暂无素材数据</div>`;
  return rows.map((row, index) => `
    <div class="rank-item">
      <div class="rank-no">${index + 1}</div>
      <div>
        <strong>${row.videoTitle}</strong>
        <p>Video ID: <span class="mono">${row.videoId || "暂无数据"}</span></p>
        <p>${row.dataDate} · ${row.decision.action}</p>
        <p>花费 ${formatUSD(row.adCost_USD)} / ${formatCNY(row.adCost_CNY)} · 点击 ${formatNumber(row.liveProductClicks, 0)} · 观看 ${formatNumber(row.liveViews, 0)}</p>
        <p>问题：${row.problem.label}</p>
      </div>
      <div>
        <strong class="${riskMode ? "down" : "up"}">${row.adCost_USD > 0 ? formatRatio(row.ROI) : "暂无数据"}</strong>
        <p>CTR ${formatPercent(row.CTR)}</p>
        <p>${row.problem.suggestion}</p>
      </div>
    </div>
  `).join("");
}

function renderCreativePerformance(currentData) {
  const creatives = getSortedCreatives(currentData.creatives.map((row) => {
    const problem = diagnoseCreativeProblem(row);
    const decision = evaluateCreativeAction(row);
    return { ...row, problem, decision };
  }));
  const summary = creatives.reduce((acc, row) => {
    acc.active += row.status === "Delivering" ? 1 : 0;
    acc.todayPosted += row.postedDate === currentData.range.end ? 1 : 0;
    acc.quality += row.qualitySource === "highQuality" || row.decision.action === "建议放量" || row.decision.action === "建议保留观察" ? 1 : 0;
    acc.liveProductClicks += row.liveProductClicks;
    acc.adCost_USD += row.adCost_USD;
    acc.adCost_CNY += row.adCost_CNY;
    acc.grossRevenue_USD += row.grossRevenue_USD;
    acc.grossRevenue_CNY += row.grossRevenue_CNY;
    acc.scale += row.decision.action === "建议放量" ? 1 : 0;
    acc.pause += row.decision.action === "建议暂停" || row.decision.action === "建议停投换素材" ? 1 : 0;
    acc.test += row.decision.action === "建议低预算测试" || row.decision.action === "建议保留观察" ? 1 : 0;
    return acc;
  }, { active: 0, todayPosted: 0, quality: 0, liveProductClicks: 0, adCost_USD: 0, adCost_CNY: 0, grossRevenue_USD: 0, grossRevenue_CNY: 0, scale: 0, pause: 0, test: 0 });
  const avgROI = safeDivide(summary.grossRevenue_USD, summary.adCost_USD);
  const bestCreative = [...creatives].filter((row) => row.decision.action === "建议放量" || row.decision.action === "建议保留观察").sort((a, b) => b.liveProductClicks - a.liveProductClicks || b.ROI - a.ROI)[0];
  const riskCreative = [...creatives].filter((row) => row.decision.action === "建议暂停" || row.decision.action === "建议停投换素材").sort((a, b) => b.adCost_CNY - a.adCost_CNY || a.liveProductClicks - b.liveProductClicks)[0];

  document.getElementById("creative-overview").innerHTML = [
    { label: "今天发布素材量", value: formatNumber(summary.todayPosted, 0) },
    { label: "投放中素材量", value: formatNumber(summary.active, 0) },
    { label: "优质素材量", value: formatNumber(summary.quality, 0) },
    { label: "总花费_CNY", value: formatCNY(summary.adCost_CNY) },
    { label: "总成交金额_CNY", value: formatCNY(summary.grossRevenue_CNY) },
    { label: "平均 ROI", value: summary.adCost_USD > 0 ? formatRatio(avgROI) : "暂无数据" },
    { label: "总商品点击", value: formatNumber(summary.liveProductClicks, 0) },
  ].map((item) => `<article class="metric-card"><div class="metric-label">${item.label}</div><div class="metric-value">${item.value}</div></article>`).join("");

  document.getElementById("creative-actions").innerHTML = `
    <article class="action-card up"><h3>放量池</h3><div class="action-count up">${formatNumber(summary.scale, 0)}</div><p>优先处理：点击反馈和回传表现明显更好的素材。</p><p>执行建议：小幅提预算，继续看观看、商品点击和成交是否同步提升。</p></article>
    <article class="action-card watch"><h3>测试池</h3><div class="action-count">${formatNumber(summary.test, 0)}</div><p>优先处理：样本偏少但存在一定点击信号的素材。</p><p>执行建议：低预算持续测试，重点看 CTR 和商品点击量。</p></article>
    <article class="action-card down"><h3>暂停池</h3><div class="action-count down">${formatNumber(summary.pause, 0)}</div><p>优先处理：已有消耗但没有承接或明显低效的素材。</p><p>执行建议：暂停原素材，优先重做封面、文案和卖点钩子。</p></article>
  `;

  document.getElementById("creative-focus").innerHTML = `
    <article class="focus-card"><h3>重点素材</h3>${bestCreative ? `<p><strong>${bestCreative.videoTitle}</strong></p><p>Video ID: <span class="mono">${bestCreative.videoId}</span></p><p>${bestCreative.dataDate} · ${bestCreative.decision.action}</p><p>花费 ${formatUSD(bestCreative.adCost_USD)} / ${formatCNY(bestCreative.adCost_CNY)} · 点击 ${formatNumber(bestCreative.liveProductClicks, 0)}</p><p>${bestCreative.decision.reason}</p>` : `<p>当前周期暂无重点素材</p>`}</article>
    <article class="focus-card"><h3>重点风险</h3>${riskCreative ? `<p><strong>${riskCreative.videoTitle}</strong></p><p>Video ID: <span class="mono">${riskCreative.videoId}</span></p><p>${riskCreative.dataDate} · ${riskCreative.decision.action}</p><p>花费 ${formatUSD(riskCreative.adCost_USD)} / ${formatCNY(riskCreative.adCost_CNY)} · LIVE views ${formatNumber(riskCreative.liveViews, 0)}</p><p>${riskCreative.decision.reason}</p>` : `<p>当前周期暂无高花费风险素材</p>`}</article>
  `;

  document.getElementById("top-roi-list").innerHTML = renderRankList([...creatives].filter((row) => row.decision.action === "建议放量" || row.decision.action === "建议保留观察").sort((a, b) => b.liveProductClicks - a.liveProductClicks || b.ROI - a.ROI).slice(0, 10), false);
  document.getElementById("risk-creative-list").innerHTML = renderRankList([...creatives].filter((row) => row.decision.action === "建议暂停" || row.decision.action === "建议停投换素材").sort((a, b) => b.adCost_CNY - a.adCost_CNY || a.liveProductClicks - b.liveProductClicks).slice(0, 10), true);

  const table = document.getElementById("creative-detail-table");
  if (!creatives.length) {
    table.innerHTML = `<tbody><tr><td class="empty-state">当前筛选范围暂无广告素材明细</td></tr></tbody>`;
    return;
  }
  table.innerHTML = `
    <thead><tr><th>data_date</th><th>Video ID</th><th>Video title</th><th>Status</th><th>LIVE ads impressions</th><th>adCost_USD</th><th>adCost_CNY</th><th>LIVE ads clicks</th><th>CTR</th><th>SKU orders</th><th>grossRevenue_USD</th><th>grossRevenue_CNY</th><th>ROI</th><th>LIVE views</th><th>LIVE product clicks</th><th>Average LIVE view duration</th><th>问题识别</th><th>优化建议</th><th>建议动作</th><th>判断依据</th></tr></thead>
    <tbody>
      ${creatives.slice(0, 50).map((row) => `
        <tr>
          <td class="mono">${row.dataDate}</td><td class="mono">${row.videoId || "暂无数据"}</td><td>${row.videoTitle}</td><td>${row.status}</td>
          <td>${formatNumber(row.liveAdsImpressions, 0)}</td><td>${formatUSD(row.adCost_USD)}</td><td>${formatCNY(row.adCost_CNY)}</td><td>${formatNumber(row.liveAdsClicks, 0)}</td>
          <td>${formatPercent(row.CTR)}</td><td>${formatNumber(row.skuOrders, 0)}</td><td>${formatUSD(row.grossRevenue_USD)}</td><td>${formatCNY(row.grossRevenue_CNY)}</td>
          <td>${row.adCost_USD > 0 ? formatRatio(row.ROI) : "暂无数据"}</td><td>${formatNumber(row.liveViews, 0)}</td><td>${formatNumber(row.liveProductClicks, 0)}</td><td>${formatSeconds(row.avgLiveViewDuration)}</td>
          <td>${row.problem.label}</td><td>${row.problem.suggestion}</td><td>${row.decision.action}</td><td>${row.decision.reason}</td>
        </tr>
      `).join("")}
    </tbody>
  `;
}

function renderIssueDetection(current, previous) {
  const issues = [];
  const gmvMom = calculateMoM(current.GMV_CNY, previous.GMV_CNY);
  const entryMom = calculateMoM(current.entryRate, previous.entryRate);
  const clickMom = calculateMoM(current.productClickRate, previous.productClickRate);
  const conversionMom = calculateMoM(current.conversionRate, previous.conversionRate);
  if (gmvMom.deltaRate !== null && gmvMom.deltaRate <= -0.1) issues.push({ title: "GMV 下滑", severity: Math.abs(gmvMom.deltaRate) * Math.max(current.GMV_CNY, 1), current: formatCNY(current.GMV_CNY), previous: formatCNY(previous.GMV_CNY), rate: formatDeltaRate(gmvMom.deltaRate), reason: "成交维度转弱，当前周期 GMV 明显低于上周期。", action: "优先复盘高转化场次脚本、福利机制和上架节奏。" });
  if (current.liveAdCost_CNY > previous.liveAdCost_CNY && current.liveAdGMV_CNY <= previous.liveAdGMV_CNY) issues.push({ title: "投放效率下降", severity: current.liveAdCost_CNY - previous.liveAdCost_CNY, current: `${formatCNY(current.liveAdCost_CNY)} / ${formatCNY(current.liveAdGMV_CNY)}`, previous: `${formatCNY(previous.liveAdCost_CNY)} / ${formatCNY(previous.liveAdGMV_CNY)}`, rate: formatDeltaRate(calculateMoM(current.liveAdROI, previous.liveAdROI).deltaRate), reason: "广告花费上升但广告 GMV 未同步提升，投放效率变弱。", action: "压缩低效投放计划，优先保留高点击高回传素材。" });
  if (entryMom.deltaRate !== null && entryMom.deltaRate <= -0.1) issues.push({ title: "观看点击效率下降", severity: 80000, current: formatPercent(current.entryRate), previous: formatPercent(previous.entryRate), rate: formatDeltaRate(entryMom.deltaRate), reason: "直播曝光到观看进入的承接效率下降。", action: "优化封面、预热视频和开播利益点，提升曝光后的进入率。" });
  if (clickMom.deltaRate !== null && clickMom.deltaRate <= -0.1) issues.push({ title: "商品点击效率下降", severity: 70000, current: formatPercent(current.productClickRate), previous: formatPercent(previous.productClickRate), rate: formatDeltaRate(clickMom.deltaRate), reason: "商品曝光到点击转化走弱，讲品和挂车提醒需要加强。", action: "提高强利益品露出频次，缩短讲解到挂车路径。" });
  if (conversionMom.deltaRate !== null && conversionMom.deltaRate <= -0.1) issues.push({ title: "点击成交转化下降", severity: 60000, current: formatPercent(current.conversionRate), previous: formatPercent(previous.conversionRate), rate: formatDeltaRate(conversionMom.deltaRate), reason: "商品点击到订单成交的转化下降，成交链路出现阻力。", action: "检查价格、库存、客服回复和支付路径。" });
  if (current.liveAdCost_CNY > 0 && current.liveAdROI < 1) issues.push({ title: "广告亏损", severity: 100000, current: formatRatio(current.liveAdROI), previous: formatRatio(previous.liveAdROI), rate: formatDeltaRate(calculateMoM(current.liveAdROI, previous.liveAdROI).deltaRate), reason: "直播整体广告 ROI 低于 1，同币种口径下投产为负。", action: "立即停掉低效投放，优先保留高转化时段和优质素材。" });
  const top3 = issues.sort((a, b) => b.severity - a.severity).slice(0, 3);
  const root = document.getElementById("issue-list");
  if (!top3.length) {
    root.innerHTML = `<div class="empty-state">当前周期未触发重点风险项</div>`;
    return;
  }
  root.innerHTML = top3.map((issue) => `
    <article class="issue-card">
      <div class="issue-head"><strong>${issue.title}</strong><span class="delta-pill down">${issue.rate}</span></div>
      <div class="issue-metrics"><span>当前值 ${issue.current}</span><span>上周期值 ${issue.previous}</span><span>环比率 ${issue.rate}</span></div>
      <div class="issue-body">可能原因：${issue.reason}</div>
      <div class="issue-body">建议动作：${issue.action}</div>
    </article>
  `).join("");
}

function renderWorkspace() {
  const countries = safeArray(activeData.meta?.countries);
  const stores = safeArray(activeData.meta?.stores);
  const status = document.getElementById("workspace-status");
  const badge = document.getElementById("workspace-badge");
  const copy = document.getElementById("workspace-copy");
  const note = document.getElementById("workspace-note");
  const workspaceCountryCount = document.getElementById("workspace-country-count");
  const workspaceStoreCount = document.getElementById("workspace-store-count");
  const workspaceCreativeCount = document.getElementById("workspace-creative-count");
  if (workspaceCountryCount) workspaceCountryCount.textContent = formatNumber(countries.length, 0);
  if (workspaceStoreCount) workspaceStoreCount.textContent = formatNumber(stores.length, 0);
  if (workspaceCreativeCount) {
    workspaceCreativeCount.textContent = formatNumber(
      Object.values(activeData.material_days || {}).reduce((sum, day) => sum + safeArray(day.all_materials_top).length, 0),
      0
    );
  }
  const hasSaved = Boolean(window.localStorage?.getItem(STORAGE_KEY));
  if (hasUnsavedChanges) {
    status.textContent = `已载入新数据，待保存${pendingDatasetName ? ` · ${pendingDatasetName}` : ""}`;
    badge.textContent = "预览中";
    copy.textContent = "页面已按新数据重算，但尚未覆盖本地稳定版本。确认无误后再点击“保存更新”。";
    if (note) note.textContent = "当前是安全预览状态，关闭页面不会自动覆盖已保存数据。";
    return;
  }
  status.textContent = hasSaved ? "当前使用已保存直播数据" : "当前使用默认直播数据";
  badge.textContent = hasSaved ? "已保存" : "稳定模式";
  copy.textContent = "后续可接入其他国家、其他店铺的数据。当前支持导入符合直播看板结构的 JSON / JS 数据文件，并手动保存到本地浏览器。";
  if (note) note.textContent = "导入后先预览，确认无误再保存更新，避免覆盖当前稳定数据。";
}

function buildCountryAggregate(countryId, range) {
  const stores = safeArray(activeData.meta?.stores).filter((store) => store.country_id === countryId);
  const daily = stores.flatMap((store) => filterByDate(buildDailyRows(store.store_id), "date", range));
  const summary = summarizeDailyRows(daily);
  return {
    stores,
    summary,
  };
}

function renderCountryOverview(range) {
  const countries = safeArray(activeData.meta?.countries);
  const root = document.getElementById("country-overview-grid");
  root.innerHTML = countries
    .map((country) => {
      const aggregate = buildCountryAggregate(country.country_id, range);
      return `
        <article class="country-card ${state.countryId === country.country_id ? "active" : ""}" data-country-id="${country.country_id}">
          <div class="country-card-head">
            <div>
              <p class="mini-label">Country</p>
              <h3>${country.country_name}</h3>
            </div>
            <span class="state-chip">${formatNumber(aggregate.stores.length, 0)} 店</span>
          </div>
          <div class="country-main">${formatCNY(aggregate.summary.GMV_CNY)}</div>
          <div class="metric-subtext">当前周期 GMV</div>
          <div class="country-meta">
            <div><span>广告花费</span><strong>${formatCNY(aggregate.summary.liveAdCost_CNY)}</strong></div>
            <div><span>广告 ROI</span><strong>${formatRatio(aggregate.summary.liveAdROI)}</strong></div>
            <div><span>观看次数</span><strong>${formatNumber(aggregate.summary.viewCount, 0)}</strong></div>
            <div><span>订单数</span><strong>${formatNumber(aggregate.summary.orderCount, 0)}</strong></div>
          </div>
        </article>
      `;
    })
    .join("");

  root.querySelectorAll(".country-card").forEach((card) => {
    card.addEventListener("click", () => {
      state.countryId = card.dataset.countryId;
      bindFilters(true);
      refreshDashboard();
    });
  });
}

function renderStoreSummary(range) {
  const stores = getScopedStores();
  const root = document.getElementById("store-summary-grid");
  root.innerHTML = stores
    .map((store) => {
      const daily = filterByDate(buildDailyRows(store.store_id), "date", range);
      const summary = summarizeDailyRows(daily);
      return `
        <article class="store-summary-card ${state.storeId === store.store_id ? "active" : ""}" data-store-id="${store.store_id}">
          <div class="store-summary-head">
            <div>
              <p class="mini-label">Store</p>
              <h3>${store.store_name}</h3>
            </div>
            <span class="state-chip">${store.country_name}</span>
          </div>
          <div class="store-summary-main">${formatCNY(summary.GMV_CNY)}</div>
          <div class="metric-subtext">当前周期店铺 GMV</div>
          <div class="store-summary-meta">
            <div><span>直播时长</span><strong>${formatHours(summary.liveHours)}</strong></div>
            <div><span>时效</span><strong>${formatCNY(summary.timeliness)}</strong></div>
            <div><span>广告花费</span><strong>${formatCNY(summary.liveAdCost_CNY)}</strong></div>
            <div><span>短引占比</span><strong>${formatPercent(summary.shortVideoSpendShare)}</strong></div>
          </div>
        </article>
      `;
    })
    .join("");

  root.querySelectorAll(".store-summary-card").forEach((card) => {
    card.addEventListener("click", () => {
      state.storeId = card.dataset.storeId;
      state.selectedTrendPointIndex = null;
      bindFilters(true);
      refreshDashboard();
    });
  });
}

function updateTopMeta(currentData, previousData) {
  const fx = activeData.meta?.currency_definition || {};
  const fxBadge = document.getElementById("fx-badge");
  if (fxBadge) {
    fxBadge.textContent = `汇率 USD→CNY ${formatNumber(fx.usd_to_cny || 0, 4)} / PHP→CNY ${formatNumber(fx.php_to_cny || 0, 6)}`;
  }
  const store = currentStore();
  document.getElementById("period-summary").textContent = `当前周期：${currentData.range.start} 至 ${currentData.range.end} · ${store?.country_name || "默认国家"} · ${store?.store_name || "当前店铺"} · ${currentData.daily.length} 个日汇总点`;
  document.getElementById("period-compare-summary").textContent = `上周期：${previousData.range.start} 至 ${previousData.range.end} · ${previousData.daily.length} 个日汇总点`;
}

function refreshDashboard() {
  const currentData = getCurrentPeriodData();
  const previousData = getPreviousPeriodData();
  renderCountryOverview(currentData.range);
  renderStoreSummary(currentData.range);
  renderWorkspace();
  updateTopMeta(currentData, previousData);
  renderOverview(currentData.summary, previousData.summary);
  renderFiveDimensionFourRate(currentData, previousData);
  renderTrend(currentData);
  renderLiveDetailTable(currentData);
  renderCreativePerformance(currentData);
  renderIssueDetection(currentData.summary, previousData.summary);
}

function parseImportedText(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) return JSON.parse(trimmed);
  if (trimmed.startsWith("window.LIVE_DASHBOARD_DATA")) {
    const sandbox = {};
    // eslint-disable-next-line no-new-func
    const loader = new Function("sandbox", `${trimmed}; return window.LIVE_DASHBOARD_DATA;`);
    return loader(sandbox);
  }
  throw new Error("仅支持当前直播看板结构的 JSON 或 live_dashboard_data.js 文件");
}

function applyImportedDataset(raw, options = {}) {
  const { persist = false, sourceName = "" } = options;
  if (!validateDatasetShape(raw)) {
    throw new Error("数据结构不匹配当前直播看板");
  }
  activeData = normalizeDataset(raw);
  syncStateToActiveData();
  state.videoIdQuery = "";
  state.selectedTrendPointIndex = null;
  hasUnsavedChanges = !persist;
  pendingDatasetName = sourceName;
  remoteDatasetSignature = getDatasetSignature(activeData);
  if (persist) persistDataset();
  bindFilters(true);
  refreshDashboard();
}

function syncPeriodButtons() {
  document.querySelectorAll("#period-switch button").forEach((button) => {
    button.classList.toggle("active", button.dataset.period === state.period);
  });
}

function bindFilters(repaintOnly = false) {
  const countryFilter = document.getElementById("countryFilter");
  const storeFilter = document.getElementById("storeFilter");
  const fromDate = document.getElementById("fromDate");
  const toDate = document.getElementById("toDate");
  const trendMetric = document.getElementById("trendMetric");
  const creativeSort = document.getElementById("creativeSort");
  const videoIdSearch = document.getElementById("videoIdSearch");

  const countries = [{ country_id: "all", country_name: "全部国家" }, ...safeArray(activeData.meta?.countries)];
  countryFilter.innerHTML = countries.map((item) => `<option value="${item.country_id}">${item.country_name}</option>`).join("");
  if (!countries.find((item) => item.country_id === state.countryId)) state.countryId = "all";
  countryFilter.value = state.countryId;

  const stores = getScopedStores();
  if (!stores.find((item) => item.store_id === state.storeId)) state.storeId = stores[0]?.store_id || "";
  storeFilter.innerHTML = stores.map((item) => `<option value="${item.store_id}">${item.store_name}</option>`).join("");
  storeFilter.value = state.storeId;

  fromDate.value = state.fromDate;
  toDate.value = state.toDate;
  trendMetric.innerHTML = trendMetricOptions.map((item) => `<option value="${item.key}">${item.label}</option>`).join("");
  trendMetric.value = state.trendMetric;
  creativeSort.value = state.creativeSort;
  videoIdSearch.value = state.videoIdQuery;
  syncPeriodButtons();

  if (repaintOnly) return;

  countryFilter.addEventListener("change", (event) => {
    state.countryId = event.target.value;
    bindFilters(true);
    refreshDashboard();
  });
  storeFilter.addEventListener("change", (event) => {
    state.storeId = event.target.value;
    state.selectedTrendPointIndex = null;
    refreshDashboard();
  });
  fromDate.addEventListener("change", (event) => {
    state.fromDate = event.target.value;
    if (state.fromDate > state.toDate) {
      state.toDate = state.fromDate;
      toDate.value = state.toDate;
    }
    state.period = "custom";
    syncPeriodButtons();
    state.selectedTrendPointIndex = null;
    refreshDashboard();
  });
  toDate.addEventListener("change", (event) => {
    state.toDate = event.target.value;
    if (state.toDate < state.fromDate) {
      state.fromDate = state.toDate;
      fromDate.value = state.fromDate;
    }
    if (state.period === "day") {
      state.fromDate = state.toDate;
      fromDate.value = state.fromDate;
    } else {
      state.period = "custom";
      syncPeriodButtons();
    }
    state.selectedTrendPointIndex = null;
    refreshDashboard();
  });
  trendMetric.addEventListener("change", (event) => {
    state.trendMetric = event.target.value;
    state.selectedTrendPointIndex = null;
    refreshDashboard();
  });
  creativeSort.addEventListener("change", (event) => {
    state.creativeSort = event.target.value;
    refreshDashboard();
  });
  videoIdSearch.addEventListener("input", (event) => {
    state.videoIdQuery = event.target.value || "";
    refreshDashboard();
  });
  document.getElementById("toggle-live-sort").addEventListener("click", () => {
    state.liveSortAsc = !state.liveSortAsc;
    renderLiveDetailTable(getCurrentPeriodData());
  });
  document.querySelectorAll("#period-switch button").forEach((button) => {
    button.addEventListener("click", () => {
      state.period = button.dataset.period;
      if (state.period === "day") {
        state.fromDate = state.toDate;
        fromDate.value = state.fromDate;
      }
      syncPeriodButtons();
      state.selectedTrendPointIndex = null;
      refreshDashboard();
    });
  });

  const fileInput = document.getElementById("dataFileInput");
  document.getElementById("uploadDataBtn").addEventListener("click", () => fileInput.click());
  document.getElementById("saveDataBtn").addEventListener("click", async () => {
    try {
      persistDataset();
      await pushRemoteDataset(activeData);
      hasUnsavedChanges = false;
      pendingDatasetName = "";
      remoteDatasetSignature = getDatasetSignature(activeData);
      renderWorkspace();
      if (isRemoteMode()) {
        window.alert("数据已保存，并同步到在线共享站点。");
      }
    } catch (error) {
      console.error(error);
      window.alert(`本地已保存，但在线同步失败：${error.message || "未知错误"}`);
    }
  });
  document.getElementById("exportDataBtn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(activeData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "pet-supplies-live-dashboard-data.json";
    link.click();
    URL.revokeObjectURL(url);
  });
  document.getElementById("resetDataBtn").addEventListener("click", () => {
    window.localStorage?.removeItem(STORAGE_KEY);
    activeData = normalizeDataset(defaultRawData);
    hasUnsavedChanges = false;
    pendingDatasetName = "";
    remoteDatasetSignature = getDatasetSignature(activeData);
    syncStateToActiveData();
    bindFilters(true);
    refreshDashboard();
  });
  fileInput.addEventListener("change", async (event) => {
    try {
      const files = [...(event.target.files || [])];
      if (!files.length) return;
      if (files.some((file) => /\.xlsx$/i.test(file.name))) {
        const built = await buildDatasetFromExcelFiles(files);
        applyImportedDataset(built, { persist: false, sourceName: `Excel批量导入（${files.length}个文件）` });
      } else {
        const file = files[0];
        const text = await file.text();
        const parsed = parseImportedText(text);
        applyImportedDataset(parsed, { persist: false, sourceName: file.name });
      }
    } catch (error) {
      console.error(error);
      alert("导入失败：请上传当前直播看板结构的 JSON / JS，或同时选择直播数据.xlsx + 每日广告.xlsx 文件。");
    } finally {
      event.target.value = "";
    }
  });
}

async function initializeApp() {
  const remote = await fetchRemoteDataset();
  if (remote) {
    activeData = remote;
    remoteDatasetSignature = getDatasetSignature(remote);
    persistDataset();
  } else {
    remoteDatasetSignature = getDatasetSignature(activeData);
  }
  syncStateToActiveData();
  bindFilters();
  refreshDashboard();
}

async function pollRemoteDataset() {
  if (!isRemoteMode() || hasUnsavedChanges) return;
  const remote = await fetchRemoteDataset();
  if (!remote) return;
  const nextSignature = getDatasetSignature(remote);
  if (nextSignature === remoteDatasetSignature) return;
  activeData = remote;
  remoteDatasetSignature = nextSignature;
  persistDataset();
  syncStateToActiveData();
  bindFilters(true);
  refreshDashboard();
}

initializeApp();
if (isRemoteMode()) {
  window.setInterval(pollRemoteDataset, 45000);
}
