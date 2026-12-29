#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Buyer-Demand-First Monthly Report Generator (HTML + 1-page A4 DOCX) for ATTech.
Answers one core business question: "What did external Taiwan visitors come looking for?"
Pure Taiwan external baseline: automatically excludes overseas traffic & Beitun District (HQ).

Usage:
  python generate_monthly_report.py \
      --curr "attech0824/analysis report/2026.12" \
      --prev "attech0824/analysis report/2026.11" \
      --label "2026年12月" \
      --prev-label "11月" \
      --out-prefix "attech0824/analysis report/202612_網站成效報告"
"""

import argparse
import glob
import json
import os
import re
import sys
import pandas as pd
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_ALIGN_VERTICAL
from docx.oxml import parse_xml
from docx.oxml.ns import nsdecls, qn

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from analyze_traffic import TW_DISTRICTS, EXCLUDED_INTERNAL_CITIES, parse_item_views_csv

COUNTY_ZH = {
    "Taipei City": "台北市", "New Taipei City": "新北市", "Taoyuan City": "桃園市",
    "Taichung City": "台中市", "Tainan City": "台南市", "Kaohsiung City": "高雄市",
    "Keelung City": "基隆市", "Hsinchu City": "新竹市", "Hsinchu County": "新竹縣",
    "Miaoli County": "苗栗縣", "Changhua County": "彰化縣", "Nantou County": "南投縣",
    "Yunlin County": "雲林縣", "Chiayi City": "嘉義市", "Chiayi County": "嘉義縣",
    "Pingtung County": "屏東縣", "Yilan County": "宜蘭縣", "Hualien County": "花蓮縣",
    "Taitung County": "台東縣",
}


def parse_ga4_cities(folder: str):
    files = sorted(glob.glob(os.path.join(folder, "報表數據匯報*.csv")))
    if not files:
        return {}
    cities = {}
    with open(files[0], "r", encoding="utf-8-sig") as f:
        lines = [l.strip() for l in f]
    in_city = False
    for line in lines:
        if not line or line.startswith("#"):
            if in_city:
                break
            continue
        if line.startswith("城市,"):
            in_city = True
            continue
        if in_city:
            idx = line.rfind(",")
            if idx > 0:
                cities[line[:idx]] = int(line[idx + 1 :])
    return cities


def load_item_views_tw(folder: str):
    files = sorted(set(glob.glob(os.path.join(folder, "download*.csv")) + glob.glob(os.path.join(folder, "*-1.csv"))))
    for fp in files:
        if "報表數據匯報" in os.path.basename(fp):
            continue
        df = parse_item_views_csv(fp)
        if not df.empty and "已看過的商品數" in df.columns:
            beitun = int(df[df["城市"].isin(EXCLUDED_INTERNAL_CITIES)]["已看過的商品數"].sum())
            tw = df[(df["國家/地區"] == "Taiwan") & (~df["城市"].isin(EXCLUDED_INTERNAL_CITIES))].copy()
            return tw, beitun
    return pd.DataFrame(), 0


def parse_gsc_data(folder: str):
    tw_metrics = {"clicks": 0, "impressions": 0, "ctr": 0.0, "pos": 0.0}
    queries = pd.DataFrame()
    # Try split CSVs first
    if os.path.exists(os.path.join(folder, "國家_地區.csv")):
        co = pd.read_csv(os.path.join(folder, "國家_地區.csv"))
        tw = co[co["國家/地區"] == "台灣"]
        if not tw.empty:
            r = tw.iloc[0]
            tw_metrics = {
                "clicks": int(r["點擊"]), "impressions": int(r["曝光"]),
                "ctr": float(str(r["點閱率"]).replace("%", "")), "pos": float(r["排名"])
            }
        if os.path.exists(os.path.join(folder, "查詢.csv")):
            queries = pd.read_csv(os.path.join(folder, "查詢.csv"))
        return tw_metrics, queries

    # Try XLSX
    for xf in sorted(glob.glob(os.path.join(folder, "*.xlsx"))):
        try:
            xl = pd.ExcelFile(xf)
            if "國家_地區" not in xl.sheet_names:
                continue
            co = pd.read_excel(xf, sheet_name="國家_地區")
            tw = co[co["國家/地區"] == "台灣"]
            if not tw.empty:
                r = tw.iloc[0]
                ctr_raw = r["點閱率"]
                ctr_val = float(str(ctr_raw).replace("%", "")) * (100 if isinstance(ctr_raw, float) and ctr_raw <= 1 else 1)
                tw_metrics = {
                    "clicks": int(r["點擊"]), "impressions": int(r["曝光"]),
                    "ctr": ctr_val, "pos": float(r["排名"])
                }
            if "查詢" in xl.sheet_names:
                queries = pd.read_excel(xf, sheet_name="查詢")
            break
        except Exception:
            continue
    return tw_metrics, queries


def classify_queries(qdf: pd.DataFrame):
    if qdf.empty:
        return []
    buying_kw = re.compile(r"廠商|哪裡買|替代|供應商|好買|買|代理|沒人賣|buy", re.I)
    brand_kw = re.compile(r"宏威|attech|dorf\s*ketal", re.I)
    generic_kw = re.compile(r"消光|聚丙烯|樹脂|碳黑|矽烷|密著|蠟|resin|carbon\s*black|matting|silane|wax|chain\s*extender|powder\s*coating", re.I)

    buying, clicked_models, generic_mat, missed_high_imp = [], [], [], []
    for _, row in qdf.iterrows():
        q = str(row["熱門查詢項目"]).strip()
        c = int(row["點擊"])
        imp = int(row["曝光"])
        pos = float(row["排名"])
        if buying_kw.search(q):
            buying.append((q, c, imp))
        elif c > 0 and not brand_kw.search(q):
            if generic_kw.search(q):
                generic_mat.append((q, c, imp))
            else:
                clicked_models.append((q, c, imp))
        elif c == 0 and imp >= 15 and not brand_kw.search(q):
            missed_high_imp.append((q, c, imp, pos))

    buying.sort(key=lambda x: (-x[1], -x[2]))
    clicked_models.sort(key=lambda x: (-x[1], -x[2]))
    generic_mat.sort(key=lambda x: (-x[1], -x[2]))
    missed_high_imp.sort(key=lambda x: -x[2])

    return [
        ("找代理 / 替代料 / 採購", "高詢價意圖", "、".join(f"{q}({c}點)" if c else f"{q}({i}曝)" for q, c, i in buying[:8]) or "—"),
        ("找特定型號（已點擊）", "精準規格比對", "、".join(f"{q}({c}點)" for q, c, _ in clicked_models[:10]) or "—"),
        ("找材料 / 應用類別", "配方選材研究", "、".join(f"{q}({c}點)" for q, c, _ in generic_mat[:8]) or "—"),
        ("有大量搜尋但未點進來", "流失潛在商機", "、".join(f"{q}({i}曝/#{(p):.0f})" for q, _, i, p in missed_high_imp[:8]) or "—"),
    ]


def build_content_recommendations(qdf: pd.DataFrame, tw_items: pd.DataFrame):
    """Build concise, data-backed website product-info strengthening recommendations."""
    recs = []
    # 1. High-impression zero/low-click models (e.g., Tyzor series)
    missed_tyzor = []
    if not qdf.empty:
        for _, r in qdf.iterrows():
            q = str(r["熱門查詢項目"]).strip()
            if "tyzor" in q.lower() and int(r["點擊"]) <= 1 and int(r["曝光"]) >= 30:
                missed_tyzor.append(f"{q}({int(r['曝光'])}曝)")
    if missed_tyzor:
        recs.append((
            "Tyzor® 鈦/鋯酸酯系列",
            "、".join(missed_tyzor[:6]),
            "補齊中英文應用對照表、催化/交聯選型指南與 TDS 下載，將第 2–3 頁高曝光型號推進第一頁"
        ))

    # 2. Top viewed Carbon Black cluster
    cb_skus = []
    if not tw_items.empty:
        for sku, cnt in tw_items.groupby("項目名稱")["已看過的商品數"].sum().sort_values(ascending=False).items():
            if any(k in sku.upper() for k in ("LAMP BLACK", "COLOUR BLACK", "HIBLACK", "NEROX", "PRINTEX", "NIPEX", "XPB")):
                cb_skus.append(f"{sku}({int(cnt)}次)")
    if cb_skus:
        recs.append((
            "Orion 特級碳黑系列",
            "、".join(cb_skus[:5]),
            "強化黑度/粒徑/應用對照表，於碳黑技術頁標題加入「台灣代理/現貨/樣品」，拉升第一頁點擊率"
        ))

    # 3. Silane & Coupling Agents
    sil_skus = []
    if not tw_items.empty:
        for sku, cnt in tw_items.groupby("項目名稱")["已看過的商品數"].sum().sort_values(ascending=False).items():
            if any(k in sku.upper() for k in ("GLYMO", "1189", "AMEO", "AMMO", "MTES", "VTEO", "HYDROSIL", "SIVO", "MEMO")):
                sil_skus.append(f"{sku}({int(cnt)}次)")
    if sil_skus:
        recs.append((
            "矽烷偶合劑系列",
            "、".join(sil_skus[:4]),
            "補強官能基×基材（金屬/玻璃/樹脂）對應表與常見競品「替代型號」對照，承接高採購意圖搜尋"
        ))

    # 4. Matting Agent / Adhesion / Resins
    oth_skus = []
    if not tw_items.empty:
        for sku, cnt in tw_items.groupby("項目名稱")["已看過的商品數"].sum().sort_values(ascending=False).items():
            if any(k in sku.upper() for k in ("ACEMATT", "CPP", "AEROSIL", "CLEARLINK", "MP 45", "MG-90S", "RS ", "MRG", "MRP")):
                oth_skus.append(f"{sku}({int(cnt)}次)")
    if oth_skus:
        recs.append((
            "消光粉 / 密著促進劑 / 樹脂",
            "、".join(oth_skus[:5]),
            "補充添加比例建議、PP/TPO/木器/金屬適用底材說明與配方 FAQ，提升頁面停留與詢價轉換"
        ))

    return recs


def build_reports(args):
    cities_curr = parse_ga4_cities(args.curr)
    cities_prev = parse_ga4_cities(args.prev) if args.prev else {}
    tw_users_curr = sum(cities_curr.get(en, 0) for en in TW_DISTRICTS)
    tw_users_prev = sum(cities_prev.get(en, 0) for en in TW_DISTRICTS)
    tw_dist_curr = sum(1 for en in TW_DISTRICTS if cities_curr.get(en, 0) > 0)
    beitun_users = sum(cities_curr.get(c, 0) for c in EXCLUDED_INTERNAL_CITIES)

    gsc_curr, q_curr = parse_gsc_data(args.curr)
    gsc_prev, _ = parse_gsc_data(args.prev) if args.prev else ({"clicks": 0, "impressions": 0, "ctr": 0.0, "pos": 0.0}, pd.DataFrame())
    intent_rows = classify_queries(q_curr)

    tw_items_curr, beitun_views = load_item_views_tw(args.curr)
    tw_items_prev, _ = load_item_views_tw(args.prev) if args.prev else (pd.DataFrame(), 0)

    views_curr = int(tw_items_curr["已看過的商品數"].sum()) if not tw_items_curr.empty else 0
    skus_curr = int(tw_items_curr["項目名稱"].nunique()) if not tw_items_curr.empty else 0
    views_prev = int(tw_items_prev["已看過的商品數"].sum()) if not tw_items_prev.empty else 0
    skus_prev = int(tw_items_prev["項目名稱"].nunique()) if not tw_items_prev.empty else 0

    views_pct = ((views_curr - views_prev) / views_prev * 100.0) if views_prev else 0.0
    clicks_pct = ((gsc_curr["clicks"] - gsc_prev["clicks"]) / gsc_prev["clicks"] * 100.0) if gsc_prev["clicks"] else 0.0
    imp_pct = ((gsc_curr["impressions"] - gsc_prev["impressions"]) / gsc_prev["impressions"] * 100.0) if gsc_prev["impressions"] else 0.0

    # Top 16 SKUs (Taiwan external) with county breakdown
    top_skus = []
    if not tw_items_curr.empty:
        sku_grp = tw_items_curr.groupby("項目名稱")["已看過的商品數"].sum().sort_values(ascending=False)
        for sku, cnt in sku_grp.head(16).items():
            sub = tw_items_curr[tw_items_curr["項目名稱"] == sku]
            c_counts = sub.groupby("區域")["已看過的商品數"].sum().sort_values(ascending=False)
            counties = "、".join(f"{COUNTY_ZH.get(r, r)}({v})" for r, v in c_counts.head(3).items())
            top_skus.append({"sku": sku, "views": int(cnt), "counties": counties})

    # County -> SKUs demand map
    county_map = []
    if not tw_items_curr.empty:
        for reg, grp in tw_items_curr.groupby("區域"):
            tot = int(grp["已看過的商品數"].sum())
            n_sku = int(grp["項目名稱"].nunique())
            skus = grp.groupby("項目名稱")["已看過的商品數"].sum().sort_values(ascending=False)
            top_str = "、".join(f"{k}({v})" for k, v in skus.head(6).items())
            if len(skus) > 6:
                top_str += f" 等 {len(skus)} 項"
            county_map.append({
                "county": COUNTY_ZH.get(reg, reg), "views": tot, "n_sku": n_sku, "skus": top_str
            })
        county_map.sort(key=lambda x: -x["views"])

    content_recs = build_content_recommendations(q_curr, tw_items_curr)

    out_html = args.out_prefix + ".html"
    out_docx = args.out_prefix + ".docx"

    # ---------------- HTML ----------------
    intent_html = "".join(
        f"<tr><td class='nowrap'><strong>{a}</strong></td><td class='nowrap'><span class='pill pill-blue'>{b}</span></td><td>{c}</td></tr>"
        for a, b, c in intent_rows
    )
    county_html = "".join(
        f"<tr><td class='nowrap'><strong>{c['county']}</strong></td><td class='num'><strong>{c['views']}</strong></td><td class='num'>{c['n_sku']}</td><td>{c['skus']}</td></tr>"
        for c in county_map
    )
    recs_html = "".join(
        f"<tr><td class='nowrap'><strong>{a}</strong></td><td>{b}</td><td>{c}</td></tr>"
        for a, b, c in content_recs
    )
    max_v = top_skus[0]["views"] if top_skus else 1
    sku_bars_html = ""
    for i, s in enumerate(top_skus[:12], 1):
        pct = max(8, round(s["views"] / max_v * 100))
        sku_bars_html += f"""
        <div class="bar-row">
          <div class="bar-label">{i}. {s['sku']}</div>
          <div class="bar-track"><div class="bar-fill" style="width:{pct}%;"></div></div>
          <div class="bar-val"><strong>{s['views']} 次</strong></div>
          <div class="bar-meta">{s['counties']}</div>
        </div>"""

    all_skus_html = ""
    if not tw_items_curr.empty:
        sku_all = tw_items_curr.groupby("項目名稱")["已看過的商品數"].sum().sort_values(ascending=False)
        for idx, (sku, cnt) in enumerate(sku_all.items(), 1):
            sub = tw_items_curr[tw_items_curr["項目名稱"] == sku]
            c_counts = sub.groupby("區域")["已看過的商品數"].sum().sort_values(ascending=False)
            counties = "、".join(f"{COUNTY_ZH.get(r, r)}({v})" for r, v in c_counts.items())
            all_skus_html += f"<tr><td>{idx}</td><td class='nowrap'><strong>{sku}</strong></td><td class='num'><strong>{int(cnt)}</strong></td><td>{counties}</td></tr>"

    html = f"""<!DOCTYPE html>
<html lang="zh-Hant">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ATTech 宏威應用材料｜{args.label} 台灣市場訪客需求情報報表</title>
  <style>
    :root {{ --navy:#0F2942; --blue:#1F4E78; --accent:#0284C7; --teal:#0D9488; --bg:#F1F5F9; --card:#FFF; --text:#1E293B; --muted:#64748B; --border:#E2E8F0; }}
    * {{ box-sizing:border-box; margin:0; padding:0; }}
    body {{ font-family:"Microsoft JhengHei",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; background:var(--bg); color:var(--text); line-height:1.5; }}
    .container {{ width:94%; max-width:1160px; margin:0 auto; }}
    header {{ background:linear-gradient(135deg,#091E32 0%,var(--navy) 55%,var(--blue) 100%); color:#fff; padding:1.25rem 0 1.1rem; border-bottom:3px solid var(--accent); }}
    .badge {{ display:inline-block; background:rgba(2,132,199,.35); padding:.18rem .65rem; border-radius:999px; font-size:.78rem; font-weight:600; margin-bottom:.4rem; }}
    header h1 {{ font-size:1.45rem; font-weight:800; }}
    main {{ padding:1.2rem 0 2rem; }}
    section {{ margin-bottom:1.25rem; }}
    .sec-title {{ font-size:1.08rem; font-weight:800; color:var(--navy); margin-bottom:.55rem; display:flex; align-items:center; gap:.45rem; }}
    .sec-title::before {{ content:""; width:4px; height:1rem; background:var(--accent); border-radius:2px; }}
    .grid-4 {{ display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:.75rem; }}
    @media (max-width:900px) {{ .grid-4 {{ grid-template-columns:repeat(2,minmax(0,1fr)); }} }}
    .card {{ background:var(--card); border:1px solid var(--border); border-radius:10px; padding:.9rem 1.05rem; box-shadow:0 1px 3px rgba(15,41,66,.04); }}
    .kpi-label {{ font-size:.8rem; color:var(--muted); font-weight:700; }}
    .kpi-val {{ font-size:1.42rem; font-weight:800; color:var(--navy); margin:.18rem 0; }}
    .kpi-sub {{ font-size:.8rem; color:var(--teal); font-weight:600; }}
    table {{ width:100%; border-collapse:collapse; font-size:.86rem; }}
    th,td {{ padding:.45rem .65rem; border-bottom:1px solid var(--border); text-align:left; vertical-align:top; }}
    th {{ background:#F8FAFC; color:var(--navy); font-weight:700; font-size:.82rem; white-space:nowrap; }}
    td.num,th.num {{ text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap; }}
    td.nowrap {{ white-space:nowrap; }}
    .pill {{ display:inline-block; padding:.14rem .55rem; border-radius:999px; font-size:.76rem; font-weight:700; white-space:nowrap; }}
    .pill-blue {{ background:#DBEAFE; color:#1E40AF; }}
    .bar-row {{ display:grid; grid-template-columns:195px 1fr 62px 260px; align-items:center; gap:.65rem; margin-bottom:.42rem; font-size:.85rem; }}
    @media (max-width:860px) {{ .bar-row {{ grid-template-columns:150px 1fr 56px; }} .bar-meta {{ display:none; }} }}
    .bar-label {{ font-weight:700; color:var(--navy); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }}
    .bar-track {{ background:#F1F5F9; height:16px; border-radius:4px; overflow:hidden; }}
    .bar-fill {{ height:100%; background:linear-gradient(90deg,var(--blue),var(--accent)); border-radius:4px; }}
    .bar-val {{ text-align:right; color:var(--navy); white-space:nowrap; }}
    .bar-meta {{ color:var(--muted); font-size:.8rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }}
    details summary {{ cursor:pointer; font-size:.84rem; color:var(--accent); font-weight:700; margin-top:.65rem; }}
    footer {{ text-align:center; color:var(--muted); font-size:.78rem; padding:1rem 0; border-top:1px solid var(--border); background:#fff; }}
  </style>
</head>
<body>
  <header><div class="container">
    <div class="badge">台灣市場｜{args.label}</div>
    <h1>ATTech 宏威應用材料｜{args.label} 台灣市場訪客需求情報報表</h1>
  </div></header>

  <main class="container">
    <section>
      <div class="grid-4">
        <div class="card"><div class="kpi-label">台灣商品查看</div><div class="kpi-val">{views_curr} 次 / {skus_curr} 項</div><div class="kpi-sub">{views_pct:+.1f}%（{args.prev_label} {views_prev} 次 / {skus_prev} 項）</div></div>
        <div class="card"><div class="kpi-label">Google 搜尋點擊（台灣）</div><div class="kpi-val">{gsc_curr['clicks']} 次</div><div class="kpi-sub">{clicks_pct:+.1f}%（{args.prev_label} {gsc_prev['clicks']} 次）</div></div>
        <div class="card"><div class="kpi-label">Google 搜尋曝光（台灣）</div><div class="kpi-val">{gsc_curr['impressions']:,} 次</div><div class="kpi-sub">{imp_pct:+.1f}%（點擊率 {gsc_curr['ctr']:.2f}%）</div></div>
        <div class="card"><div class="kpi-label">台灣活躍訪客</div><div class="kpi-val">{tw_users_curr} 人 / {tw_dist_curr} 區</div><div class="kpi-sub">{args.prev_label}：{tw_users_prev} 人</div></div>
      </div>
    </section>

    <section>
      <div class="sec-title">1. 台灣訪客都在 Google 找什麼？（搜尋意圖分類）</div>
      <div class="card">
        <table>
          <thead><tr><th>訪客意圖</th><th>商業訊號</th><th>實際搜尋字詞</th></tr></thead>
          <tbody>{intent_html}</tbody>
        </table>
      </div>
    </section>

    <section>
      <div class="sec-title">2. 台灣訪客最常看哪些型號？（Top 12）</div>
      <div class="card">
        {sku_bars_html}
        <details><summary>展開全部 {skus_curr} 項產品查看明細</summary>
          <table style="margin-top:.5rem;"><thead><tr><th>#</th><th>產品型號</th><th class="num">查看次數</th><th>觀看縣市分布</th></tr></thead><tbody>{all_skus_html}</tbody></table>
        </details>
      </div>
    </section>

    <section>
      <div class="sec-title">3. 各縣市訪客正在找什麼？（業務備樣／拜訪清單）</div>
      <div class="card">
        <table>
          <thead><tr><th>縣市</th><th class="num">查看次數</th><th class="num">品項數</th><th>該縣市訪客查看的具體型號</th></tr></thead>
          <tbody>{county_html}</tbody>
        </table>
      </div>
    </section>

    <section>
      <div class="sec-title">4. 網站產品資訊加強建議</div>
      <div class="card">
        <table>
          <thead><tr><th>優先加強產品線</th><th>重點型號 / 依據</th><th>建議補強之網站資訊</th></tr></thead>
          <tbody>{recs_html}</tbody>
        </table>
      </div>
    </section>
  </main>
  <footer>ATTech 宏威應用材料｜{args.label} 台灣市場訪客需求情報報表</footer>
</body></html>"""
    with open(out_html, "w", encoding="utf-8") as f:
        f.write(html)

    # ---------------- 1-Page A4 DOCX ----------------
    doc = Document()
    for sec in doc.sections:
        sec.top_margin = sec.bottom_margin = Inches(0.4)
        sec.left_margin = sec.right_margin = Inches(0.5)
    style = doc.styles["Normal"]
    style.font.name = "Microsoft JhengHei"
    style._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft JhengHei")
    style.font.size = Pt(8.5)
    style.paragraph_format.space_before = Pt(0)
    style.paragraph_format.space_after = Pt(2)
    style.paragraph_format.line_spacing = 1.06

    NAVY = RGBColor(0x0F, 0x29, 0x42)
    BLUE = RGBColor(0x1F, 0x4E, 0x78)

    def style_tbl(tbl, widths, right_cols=()):
        tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
        tbl.autofit = False
        tblPr = tbl._tbl.tblPr
        tblPr.append(parse_xml(f'<w:tblW {nsdecls("w")} w:w="{int(sum(widths)*1440)}" w:type="dxa"/>'))
        tblPr.append(parse_xml(f'<w:tblLayout {nsdecls("w")} w:type="fixed"/>'))
        old_grid = tbl._tbl.find(qn("w:tblGrid"))
        if old_grid is not None:
            tbl._tbl.remove(old_grid)
        grid_xml = f'<w:tblGrid {nsdecls("w")}>' + "".join(f'<w:gridCol w:w="{int(w*1440)}"/>' for w in widths) + '</w:tblGrid>'
        tbl._tbl.insert(1, parse_xml(grid_xml))
        tblPr.append(parse_xml(
            f'<w:tblCellMar {nsdecls("w")}>'
            '<w:top w:w="26" w:type="dxa"/><w:bottom w:w="26" w:type="dxa"/>'
            '<w:left w:w="65" w:type="dxa"/><w:right w:w="65" w:type="dxa"/>'
            '</w:tblCellMar>'
        ))
        tblPr.append(parse_xml(
            f'<w:tblBorders {nsdecls("w")}><w:top w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>'
            '<w:bottom w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>'
            '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>'
            '<w:left w:val="none"/><w:right w:val="none"/><w:insideV w:val="none"/></w:tblBorders>'
        ))
        for ri, row in enumerate(tbl.rows):
            row._tr.get_or_add_trPr().append(parse_xml(f'<w:cantSplit {nsdecls("w")}/>'))
            for ci, cell in enumerate(row.cells):
                cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
                if ci < len(widths):
                    cell._tc.get_or_add_tcPr().append(parse_xml(f'<w:tcW {nsdecls("w")} w:w="{int(widths[ci]*1440)}" w:type="dxa"/>'))
                if ri == 0:
                    cell._tc.get_or_add_tcPr().append(parse_xml(f'<w:shd {nsdecls("w")} w:fill="0F2942"/>'))
                elif ri % 2 == 0:
                    cell._tc.get_or_add_tcPr().append(parse_xml(f'<w:shd {nsdecls("w")} w:fill="F8FAFC"/>'))
                for p in cell.paragraphs:
                    p.paragraph_format.space_before = Pt(0.5)
                    p.paragraph_format.space_after = Pt(0.5)
                    p.paragraph_format.line_spacing = 1.05
                    if ci in right_cols:
                        p.alignment = 2
                    for r in p.runs:
                        r.font.name = "Microsoft JhengHei"
                        r._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft JhengHei")
                        r.font.size = Pt(8.2 if ri == 0 else 7.8)
                        if ri == 0:
                            r.bold = True
                            r.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)

    def h2(txt):
        p = doc.add_paragraph()
        p.paragraph_format.space_before = Pt(6)
        p.paragraph_format.space_after = Pt(2)
        p.paragraph_format.keep_with_next = True
        r = p.add_run(txt)
        r.bold = True; r.font.size = Pt(10.5); r.font.color.rgb = NAVY

    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(4)
    r = p.add_run(f"ATTech 宏威應用材料｜{args.label} 台灣市場訪客需求情報報表")
    r.bold = True; r.font.size = Pt(13.5); r.font.color.rgb = NAVY

    # KPI 4-box
    kpi = doc.add_table(rows=2, cols=4)
    for i, (hh, vv) in enumerate([
        ("台灣商品查看", f"{views_curr} 次 / {skus_curr} 項 ({views_pct:+.1f}%)"),
        ("Google 搜尋點擊（台灣）", f"{gsc_curr['clicks']} 次 ({clicks_pct:+.1f}%)"),
        ("Google 搜尋曝光（台灣）", f"{gsc_curr['impressions']:,} 次 (CTR {gsc_curr['ctr']:.1f}%)"),
        ("台灣活躍訪客", f"{tw_users_curr} 人 / {tw_dist_curr} 行政區"),
    ]):
        kpi.rows[0].cells[i].text = hh
        kpi.rows[1].cells[i].text = vv
    style_tbl(kpi, [1.85, 1.80, 1.82, 1.80])

    # Section 1: Search Intents
    h2("1. 台灣訪客都在 Google 找什麼？（搜尋意圖分類）")
    it = doc.add_table(rows=len(intent_rows) + 1, cols=3)
    for j, hh in enumerate(["訪客意圖", "訊號", "實際搜尋字詞"]):
        it.rows[0].cells[j].text = hh
    for i, (a, b, c) in enumerate(intent_rows, 1):
        it.rows[i].cells[0].text = a
        it.rows[i].cells[1].text = b
        it.rows[i].cells[2].text = c
    style_tbl(it, [1.45, 0.90, 4.92])

    # Section 2: Top 12 SKUs (2 side-by-side columns = 6 rows)
    h2("2. 台灣訪客最常看哪些具體型號？（Top 12）")
    st = doc.add_table(rows=7, cols=6)
    for j, hh in enumerate(["#", "產品型號", "次數 / 集中縣市", "#", "產品型號", "次數 / 集中縣市"]):
        st.rows[0].cells[j].text = hh
    for i in range(6):
        L = top_skus[i] if i < len(top_skus) else None
        R = top_skus[i + 6] if (i + 6) < len(top_skus) else None
        vals = [
            str(i + 1) if L else "", L["sku"] if L else "", f"{L['views']}次｜{L['counties']}" if L else "",
            str(i + 7) if R else "", R["sku"] if R else "", f"{R['views']}次｜{R['counties']}" if R else "",
        ]
        for j, v in enumerate(vals):
            st.rows[i + 1].cells[j].text = v
    style_tbl(st, [0.25, 1.35, 2.03, 0.25, 1.35, 2.04])

    # Section 3: County -> SKUs demand map (top 10 counties in DOCX to keep clean 1-page fit)
    h2("3. 各縣市訪客正在找什麼？（業務備樣／拜訪清單）")
    doc_counties = county_map[:10]
    ct = doc.add_table(rows=len(doc_counties) + 1, cols=4)
    for j, hh in enumerate(["縣市", "次數", "品項", "該縣市訪客查看的具體型號"]):
        ct.rows[0].cells[j].text = hh
    for i, cm in enumerate(doc_counties, 1):
        ct.rows[i].cells[0].text = cm["county"]
        ct.rows[i].cells[1].text = str(cm["views"])
        ct.rows[i].cells[2].text = str(cm["n_sku"])
        ct.rows[i].cells[3].text = cm["skus"]
    style_tbl(ct, [0.75, 0.42, 0.42, 5.68], right_cols=(1, 2))

    # Section 4: Website Product Info Strengthening Recommendations
    if content_recs:
        h2("4. 網站產品資訊加強建議")
        rt = doc.add_table(rows=len(content_recs) + 1, cols=3)
        for j, hh in enumerate(["優先加強產品線", "重點型號 / 依據", "建議補強之網站資訊"]):
            rt.rows[0].cells[j].text = hh
        for i, (a, b, c) in enumerate(content_recs, 1):
            rt.rows[i].cells[0].text = a
            rt.rows[i].cells[1].text = b
            rt.rows[i].cells[2].text = c
        style_tbl(rt, [1.35, 2.25, 3.67])

    doc.save(out_docx)
    print(f"Generated Buyer-Demand Reports:\n  HTML: {out_html}\n  DOCX: {out_docx}")
    print(f"Taiwan External Items: {views_curr} views / {skus_curr} SKUs (excl Beitun={beitun_views}) | Prev: {views_prev} views / {skus_prev} SKUs")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--curr", required=True)
    ap.add_argument("--prev", default="")
    ap.add_argument("--label", required=True)
    ap.add_argument("--prev-label", default="上月")
    ap.add_argument("--out-prefix", required=True)
    build_reports(ap.parse_args())
