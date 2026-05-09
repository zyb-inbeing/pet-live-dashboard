import fs from "node:fs/promises";
import path from "node:path";
import { SpreadsheetFile, Workbook } from "@oai/artifact-tool";

const baseDir = "/Users/inbeing/Desktop/5月直播数据";
const outputDir = path.join(baseDir, "outputs", "round1_live_data_integration_20260507");

async function readCsv(fileName) {
  const text = await fs.readFile(path.join(outputDir, fileName), "utf8");
  const lines = text.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const rows = lines.map((line) => {
    const out = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      const next = line[i + 1];
      if (ch === '"') {
        if (inQuotes && next === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === "," && !inQuotes) {
        out.push(cur);
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out;
  });
  return rows;
}

function colLetter(index) {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

async function main() {
  const integrated = await readCsv("integrated_daily.csv");
  const live = await readCsv("live_daily.csv");
  const ad = await readCsv("ad_daily.csv");
  const summary = JSON.parse(await fs.readFile(path.join(outputDir, "summary.json"), "utf8"));

  const workbook = Workbook.create();
  const summarySheet = workbook.worksheets.add("Summary");
  const integratedSheet = workbook.worksheets.add("IntegratedDaily");
  const liveSheet = workbook.worksheets.add("LiveDaily");
  const adSheet = workbook.worksheets.add("AdDaily");

  const summaryRows = [
    ["直播数据网站 - 第一轮整合"],
    ["生成时间", summary.generated_at],
    ["数据范围", `${summary.date_range.start} to ${summary.date_range.end}`],
    ["直播日报天数", summary.live_days],
    ["广告日报天数", summary.ad_days],
    ["合并日报天数", summary.merged_days],
    ["直播总归因GMV", summary.live_total_gmv],
    ["直播表广告成本合计", summary.live_total_ad_cost],
    ["直播表广告GMV合计", summary.live_total_ad_gmv],
    ["直播表广告ROI", summary.live_total_ad_roi],
    ["广告导出成本合计", summary.ad_export_total_cost],
    ["广告导出GMV合计", summary.ad_export_total_gmv],
    ["广告导出ROI", summary.ad_export_total_roi],
    ["说明1", summary.notes[0]],
    ["说明2", summary.notes[1]],
    ["说明3", summary.notes[2]],
  ];

  summarySheet.getRange(`A1:B${summaryRows.length}`).values = summaryRows;
  integratedSheet.getRange(
    `A1:${colLetter(integrated[0].length - 1)}${integrated.length}`,
  ).values = integrated;
  liveSheet.getRange(`A1:${colLetter(live[0].length - 1)}${live.length}`).values = live;
  adSheet.getRange(`A1:${colLetter(ad[0].length - 1)}${ad.length}`).values = ad;

  const output = await SpreadsheetFile.exportXlsx(workbook);
  await output.save(path.join(outputDir, "live_data_round1_integration.xlsx"));
}

await main();
