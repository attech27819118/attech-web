---
name: attech-traffic-analyst
description: Analyze monthly/multi-month GA4 and Google Search Console (GSC) web traffic reports for 宏威應用材料 (www.attech.com.tw) from a business and Taiwan-market perspective, compare period-over-period trends, surface hidden data anomalies, and save structured markdown reports into each period's folder. Use whenever the user asks to analyze 網頁流量, GA4/GSC 報表, 流量趨勢, 台灣市場產品需求, or drops new CSV/XLSX files into `attech0824/analysis report/`, even if they don't explicitly mention this skill.
---

# ATTech Web Traffic & Taiwan Business Analyst

Analyze raw GA4 (`報表數據匯報*.csv`, `download*.csv`) and Google Search Console (`*Performance-on-Search*.xlsx`) exports for `www.attech.com.tw` using a deterministic Python parser, then produce factual, business-oriented, Taiwan-focused reports.

## Core Principles

1. **Zero Hallucination (資料有什麼就說什麼)**: Every metric, percentage, city, query, and product name MUST come directly from the parsed raw files. Never extrapolate, estimate, or fill in unrecorded fields. If `重要活動` (Key Events) is empty or a date range has zero-data days (e.g., `第 N 天` = 0), explicitly report the gap.
2. **Product & Page Views First (產品與畫面優先)**: Lead with **which specific products were viewed** (`download*.csv` SKUs & regional demand) and **which pages/screens users mostly look at** (GA4 top pages, active users, bounce rate). Do NOT treat GSC ranking/position, traffic channels/platforms (`google / organic`, `direct`, `Bing`, `ChatGPT`, `GitHub`), or device types as headline metrics—omit them unless specifically asked.
3. **Taiwan Market First (聚焦台灣商業價值)**: Separate **Taiwan** from overseas/noise before drawing business conclusions. Never let US long-tail impressions or datacenter traffic (e.g., `Ashburn`) distort Taiwan buyer demand.
4. **Business Perspective Over Vanity Metrics**: Translate traffic into buyer intent:
   - **Viewed Products (`download*.csv`)**: Specific SKUs (`項目名稱`) and Taiwan county/district (`區域` + `城市`) clusters.
   - **Top Screens (`網頁標題與畫面類別`)**: Which product categories, `/technology/` topics, and `/contact/` (`樣品索取與技術諮詢`) users actually spend time on.
   - **Leakage & Friction**: Flag high-bounce product pages (>70% bounce), brand-typo zero-click queries (e.g., `宏偉`), and split page titles.

## Workflow

### Step 1: Locate Input Files
Inspect the target period folders under `attech0824/analysis report/` (e.g., `2026.11/`, `2026.12/`). Identify:
- **GA4 Overview & Pages CSV**: `報表數據匯報*.csv` (multi-section CSV starting with `# 開始日期：YYYYMMDD`).
- **GA4 Item Views CSV** (optional): `download*.csv` (`商品查看次數-任意形式 1` with `項目名稱,城市,區域,國家/地區,已看過的商品數`).
- **GSC Performance XLSX**: `*Performance-on-Search*.xlsx` (sheets: `圖表`, `查詢`, `網頁`, `國家_地區`, `裝置`, `篩選器`).

### Step 2: Run Deterministic Extraction Script
Run the bundled script to parse all tables accurately (handling GA4 multi-table headers and the 6-column `總計` row quirk in `download*.csv`) without manual eyeballing:

```bash
python "<skill-dir>/scripts/analyze_traffic.py" "<period_dir_1>" ["<period_dir_2>" ...]
```

Review the printed output for:
- **Calendar days vs. active tracking days** (check `第 N 天` non-zero count so daily run-rates are accurate).
- **Taiwan GSC metrics** (`國家/地區 == 台灣`: clicks, impressions, CTR, avg position, share of total clicks).
- **Taiwan GA4 & Item Views** (`國家/地區 == Taiwan`: top counties/districts, top SKUs, and concentrated SKU×District pairs).
- **Anomalies**: high-bounce pages, split page titles, zero-click brand typos, datacenter cities (`Ashburn`), empty `重要活動`.

### Step 3: Write Reports to Target Folders
- **Single-period report** → Save in that period's folder (e.g., `2026.12/12月網頁瀏覽流量與台灣商機分析報告.md`).
- **Period-over-period comparison** → Save in the **newer** period's folder (e.g., `2026.12/11月與12月流量變化趨勢比較報告.md`).

### Step 4: Present Concise Business Summary
In your reply to the user:
- Link all generated report files using clickable `file:///` links.
- Lead with **Taiwan business takeaways** (Taiwan GSC rank/clicks, top Taiwan counties/districts & SKUs, `/contact/` & `generate_lead` conversion status, and top 2–3 actionable leaks to fix).
- Keep overseas/non-Taiwan traffic as a brief footnote unless the user asks for global breakdown.

## Report Structure Template

ALWAYS structure single-period and comparison reports with these sections:

```markdown
# 宏威應用材料 (ATTech) [期間] 網頁瀏覽與產品關注分析報告

> **資料來源**：列出實際讀取的檔案名稱與日期區間（註明只依據原始數據，不推測未記錄欄位）。

## 一、使用者都看哪些畫面居多？（熱門網頁與停留行為）
- GA4 熱門網頁排行（瀏覽次數、活躍使用者、事件數、跳出率）
- 商業意向頁（`/contact/` 樣品索取與技術諮詢、技術應用專題 `/technology/`）消長
- 異常頁面提醒（如高跳出率頁面、雙標題拆分）

## 二、什麼產品被看過？（商品查看明細，聚焦台灣）
- `download*.csv` 熱門品項排行（具體型號與查看次數）
- 台灣各縣市／行政區 × 具體型號對應表
- 台灣與主要外部市場（若有顯著查看量）對照

## 三、追蹤口徑與轉換狀態（簡要）
- 實際追蹤天數檢查（`第 N 天` 是否有零值缺口）
- `重要活動`（`generate_lead`、`download_tds`）追蹤狀態

## 四、業務與網站優化建議
- 業務端：依據台灣各區熱看型號建議備樣／拜訪重點
- 網站端：具體可執行的止血項目
```
