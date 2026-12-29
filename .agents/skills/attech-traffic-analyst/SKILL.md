---
name: attech-traffic-analyst
description: Analyze monthly or multi-month website performance for 宏威應用材料 (www.attech.com.tw) using GA4, Google Search Console (GSC), and PostHog exports, filtering strictly for Pure Taiwan external traffic (excluding overseas traffic and Taichung Beitun District internal HQ traffic), surfacing bot/crawler anomalies, and generating executive HTML + Word (.docx) monthly reports matching ATTech's established report format. Make sure to use this skill whenever the user asks to analyze 網頁成效, 網頁流量, 月報, GA4/GSC/PostHog 報表, 台灣市場產品需求, 過濾台灣/北屯區流量, 產出網站成效報告, or drops new CSV/XLSX files into `attech0824/analysis report/`, even if they don't explicitly mention this skill.
---

# ATTech Web Traffic & Pure Taiwan Monthly Report Analyst

Analyze raw **GA4**, **Google Search Console (GSC)**, and **PostHog** exports for `www.attech.com.tw`, strip out overseas noise and company HQ internal traffic (**台中北屯區 / `Beitun District`**), compare month-over-month (MoM) growth against the previous month, and generate ATTech's standard **HTML + Word (`.docx`)** monthly website performance reports.

## Why These Rules Matter

- **Taiwan Market Baseline (台灣市場)**：ATTech's primary sales territory is Taiwan, and company headquarters is located in **台中北屯區 (`Beitun District`)**. Always exclude non-Taiwan countries and `Beitun District` silently in the data layer, without calling out「不含北屯 / 已排除北屯區」or「台灣外部市場」in report titles, KPI labels, or headings — simply label it as「台灣市場」and refer to users as「訪客」(not「買主」).
- **Visitor-Demand-First Lean Format (以「台灣訪客來找什麼」為核心、1 頁精簡)**：Reports are for business/sales decisions, not vanity traffic stats. Keep Word reports concise answering 4 concrete questions: (1) **訪客在 Google 找什麼？**（依搜尋意圖分成：找代理/替代料、找特定型號、找材料類別、高曝光未點擊流失商機）(2) **台灣訪客最常看哪些具體型號？（Top 12 × 集中縣市）** (3) **各縣市訪客正在找什麼？（縣市 × 具體型號備樣清單）** (4) **網站產品資訊加強建議**（針對高曝光未點擊與高關注產品線列出具體補強方向）。Never bloat reports with long methodological excuses or unactionable traffic filler; keep full SKU lists inside collapsible `<details>` in HTML.
- **Zero Hallucination (資料有什麼就說什麼)**：Every metric, growth rate, district count, query, and product name must come directly from deterministic Python script outputs. Explicitly note date-range cutoffs (e.g., GSC ending on day 27) and any missing export files (e.g., if GA4 `商品查看次數` custom exploration CSV was not exported that month, fall back transparently to GSC product landing pages where Taiwan accounts for ~95% of clicks).
- **City Disambiguation**：In GA4 English city names, `Dali` (without `District`) is Dali, Yunnan (China) — not 台中大里區 (`Dali District`), and `Zhongshan` (without `District`) is Zhongshan, Guangdong — not 台北中山區 (`Zhongshan District`). Always use the curated `TW_DISTRICTS` mapping in `scripts/analyze_traffic.py`.

## Supported Input Files

Inspect the target month folder under `attech0824/analysis report/<YYYY.MM>/` (and the previous month folder for MoM comparison):

1. **GA4 Overview & Cities CSV**：`報表數據匯報*.csv`（含活躍使用者、網頁標題與畫面類別、來源/媒介、第 N 天、重要活動、城市）
2. **GA4 Item Views CSV** *(optional)*：`download*.csv` 或 `*-1.csv`（`商品查看次數-任意形式 1`：`項目名稱,城市,區域,國家/地區,已看過的商品數`）
3. **GSC Performance**：支援兩種匯出格式 —
   - **拆分 CSV**：`圖表.csv`、`國家_地區.csv`、`網頁.csv`、`查詢.csv`、`裝置.csv`、`篩選器.csv`
   - **單一 Excel**：`*Performance-on-Search*.xlsx` 或 `YYYYMMDD.xlsx`（含上述同名工作表）
4. **PostHog Web Analytics CSVs** *(optional)*：`trends-unique-visitors.csv`、`geography-world-map.csv`、`traffic-sources-channels.csv`、`device-breakdown-device-type.csv`、`paths-paths.csv`、`active-hours-active-hours.csv`、`frustrating-pages.csv`

## Workflow

### Step 1: Run Deterministic Analysis & Anomaly Check
Run `scripts/analyze_traffic.py` on both the current month and previous month folders to get verified, filtered numbers before writing any prose:

```bash
python "<skill-dir>/scripts/analyze_traffic.py" "<prev_month_dir>" "<curr_month_dir>"
```

Check the output for:
- **Overseas / Bot Anomaly**：Does overseas traffic exceed 50% of GA4 users, or do `第 N 天` new-user counts spike ≥3× median with ~0 returning users? Flag this clearly in the report's Data Purification callout.
- **Pure Taiwan External GA4**：Total Taiwan external users (excluding `Beitun District`), number of active districts covered, and Top growing districts vs. previous month.
- **Taiwan GSC**：Taiwan clicks, impressions, CTR, average position, click share of total, and mobile vs. desktop CTR gap.
- **PostHog & AI Referral**：Check `AI` channel (`chatgpt.com` / `gemini.google.com`) and `frustrating-pages.csv` (rage clicks / dead clicks / JS errors).

### Step 2: Generate Standard Monthly Reports (HTML + DOCX)
When the user asks to produce the monthly website performance report (e.g., 「參考上個月報告做出本月報告」), run the bundled generator script:

```bash
python "<skill-dir>/scripts/generate_monthly_report.py" \
  --curr "<curr_month_dir>" \
  --prev "<prev_month_dir>" \
  --label "<YYYY 年 MM 月>" \
  --prev-label "<上月標籤，如 11月>" \
  --out-prefix "attech0824/analysis report/<YYYYMM>_網站成效報告"
```

This generates two synchronized deliverables in `attech0824/analysis report/`:
- **`<YYYYMM>_網站成效報告.html`**：Interactive executive web report (ATTech Navy/Blue/Teal theme, KPI cards, MoM comparison tables, Top 10 district dual-bar chart, searchable Taiwan district table, 5 product-line cards + filterable product search table, high-impression low-CTR SEO opportunity table).
- **`<YYYYMM>_網站成效報告.docx`**：Print/email-ready Word document with clean Microsoft JhengHei typography and styled tables.

> **Customization note**：If the current month ALSO includes a GA4 `商品查看次數` (`download*.csv` / `*-1.csv`) file with Taiwan county/district × SKU data, enrich Section 4 with the Taiwan SKU × County breakdown (excluding `Beitun District`) alongside the GSC search data. If the user asks for additional narrative insights (e.g., 3-month SVG chart, AI search callouts, or custom business recommendations), tailor the generated HTML/DOCX accordingly while keeping all numbers 100% consistent with `analyze_traffic.py`.

### Step 3: Verify & Deliver Summary
1. Verify both generated files exist and open cleanly (e.g., inspect `.docx` text or confirm zero script errors and exact number alignment across KPI cards and tables).
2. Present a concise Traditional Chinese executive summary in chat with clickable `file:///` links to the generated `.html` and `.docx` reports, highlighting:
   - Pure Taiwan GSC growth (Clicks, Impressions, CTR, Avg Position vs. previous month)
   - Pure Taiwan External GA4 users & district expansion (explicitly stating excluded overseas & Beitun District counts)
   - Top product lines & top 2–3 high-ROI SEO actions for next month
