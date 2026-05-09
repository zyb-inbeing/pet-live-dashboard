const http = require("node:http");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const url = require("node:url");

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";
const ROOT_DIR = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT_DIR, "shared");
const SHARED_DIR = DATA_DIR;
const SHARED_DATA_PATH = path.join(SHARED_DIR, "live_dashboard_data.json");
const DEFAULT_DATA_JS_PATH = path.join(ROOT_DIR, "live_dashboard_data.js");
const UPDATE_KEY = process.env.DASHBOARD_UPDATE_KEY || "";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
};

function validateDatasetShape(payload) {
  return Boolean(
    payload &&
      payload.meta &&
      Array.isArray(payload.sessions) &&
      Array.isArray(payload.daily_rollups) &&
      payload.material_days &&
      typeof payload.material_days === "object"
  );
}

function normalizeDefaultPayload(text) {
  const trimmed = String(text || "").trim();
  const prefix = "window.LIVE_DASHBOARD_DATA =";
  if (!trimmed.startsWith(prefix)) {
    throw new Error("默认数据文件格式不正确");
  }
  const jsonText = trimmed.slice(prefix.length).trim().replace(/;$/, "");
  return JSON.parse(jsonText);
}

async function ensureSharedDir() {
  await fsp.mkdir(SHARED_DIR, { recursive: true });
}

async function loadDefaultDataset() {
  const text = await fsp.readFile(DEFAULT_DATA_JS_PATH, "utf8");
  return normalizeDefaultPayload(text);
}

async function loadSharedDataset() {
  try {
    const text = await fsp.readFile(SHARED_DATA_PATH, "utf8");
    const payload = JSON.parse(text);
    if (!validateDatasetShape(payload)) {
      throw new Error("共享数据结构不合法");
    }
    return payload;
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.warn("load shared dataset failed, fallback to default:", error.message);
    }
    return loadDefaultDataset();
  }
}

async function saveSharedDataset(payload) {
  await ensureSharedDir();
  await fsp.writeFile(SHARED_DATA_PATH, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function sendText(res, statusCode, text) {
  res.writeHead(statusCode, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(text);
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 20 * 1024 * 1024) {
        reject(new Error("请求体过大"));
        req.destroy();
      }
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

async function handleApi(req, res, pathname) {
  if (pathname === "/api/health") {
    return sendJson(res, 200, { ok: true, mode: "shared-online" });
  }

  if (pathname !== "/api/dashboard-data") {
    return sendJson(res, 404, { ok: false, error: "接口不存在" });
  }

  if (req.method === "GET") {
    const payload = await loadSharedDataset();
    return sendJson(res, 200, payload);
  }

  if (req.method === "POST") {
    if (UPDATE_KEY) {
      const provided = req.headers["x-dashboard-key"];
      if (provided !== UPDATE_KEY) {
        return sendJson(res, 401, { ok: false, error: "更新密钥不正确" });
      }
    }
    const raw = await readRequestBody(req);
    const payload = JSON.parse(raw || "{}");
    if (!validateDatasetShape(payload)) {
      return sendJson(res, 400, { ok: false, error: "数据结构不匹配当前直播看板" });
    }
    await saveSharedDataset(payload);
    return sendJson(res, 200, {
      ok: true,
      last_updated_at: payload?.meta?.last_updated_at || "",
    });
  }

  return sendJson(res, 405, { ok: false, error: "请求方法不支持" });
}

function resolveStaticFile(pathname) {
  const normalized = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.join(ROOT_DIR, normalized);
  const safePath = path.normalize(filePath);
  if (!safePath.startsWith(ROOT_DIR)) return null;
  return safePath;
}

async function handleStatic(req, res, pathname) {
  const filePath = resolveStaticFile(pathname);
  if (!filePath) {
    return sendText(res, 403, "Forbidden");
  }
  try {
    const stat = await fsp.stat(filePath);
    if (stat.isDirectory()) {
      return handleStatic(req, res, path.join(pathname, "index.html"));
    }
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": contentType });
    fs.createReadStream(filePath).pipe(res);
  } catch (error) {
    if (error.code === "ENOENT") {
      return sendText(res, 404, "Not Found");
    }
    console.error("static serve failed:", error);
    return sendText(res, 500, "Internal Server Error");
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const parsed = url.parse(req.url || "/");
    const pathname = parsed.pathname || "/";
    if (pathname.startsWith("/api/")) {
      await handleApi(req, res, pathname);
      return;
    }
    await handleStatic(req, res, pathname);
  } catch (error) {
    console.error("request failed:", error);
    sendJson(res, 500, { ok: false, error: error.message || "服务器错误" });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Live dashboard server running at http://${HOST}:${PORT}`);
});

function shutdown(signal) {
  console.log(`Received ${signal}, shutting down...`);
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 8000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
