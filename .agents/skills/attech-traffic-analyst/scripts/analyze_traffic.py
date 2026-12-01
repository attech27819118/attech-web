#!/usr/bin/env python3
"""Deterministic parser for ATTech GA4 and GSC raw exports."""

import io
import os
import sys
import glob
import pandas as pd


def parse_ga4_csv(path: str) -> dict:
    with open(path, "r", encoding="utf-8-sig") as f:
        lines = [l.rstrip("\n") for l in f]
    sections, cur = [], None
    for l in lines:
        if l.startswith("# 開始日期"):
            if cur is not None:
                sections.append(cur)
            cur = []
        elif not l.startswith("#") and cur is not None and l.strip() != "":
            cur.append(l)
    if cur is not None:
        sections.append(cur)
    dfs = {}
    for idx, sec in enumerate(sections):
        if len(sec) >= 2:
            df = pd.read_csv(io.StringIO("\n".join(sec)))
            dfs[df.columns[0]] = df
        elif len(sec) == 1:
            dfs[f"empty_{idx}"] = sec[0]
    return dfs


def parse_item_views_csv(path: str) -> pd.DataFrame:
    with open(path, "r", encoding="utf-8-sig") as f:
        lines = [l.rstrip("\n") for l in f if not l.startswith("#") and l.strip() != ""]
    header = lines[0].split(",")
    rows = []
    for l in lines[1:]:
        parts = l.split(",")
        if len(parts) == len(header) and "總計" not in parts:
            rows.append(parts)
    df = pd.DataFrame(rows, columns=header)
    if "已看過的商品數" in df.columns:
        df["已看過的商品數"] = pd.to_numeric(df["已看過的商品數"], errors="coerce").fillna(0).astype(int)
    return df


def analyze_folder(folder: str):
    print(f"\n==================== {os.path.basename(folder)} ====================")
    ga4_files = sorted(glob.glob(os.path.join(folder, "報表數據匯報*.csv")))
    dl_files = sorted(glob.glob(os.path.join(folder, "download*.csv")))
    gsc_files = sorted(glob.glob(os.path.join(folder, "*Performance-on-Search*.xlsx")))

    for gf in ga4_files:
        print(f"\n[GA4] {os.path.basename(gf)}")
        tables = parse_ga4_csv(gf)
        if "活躍使用者" in tables:
            print("Overview:\n", tables["活躍使用者"].to_string(index=False))
        if "第 N 天" in tables:
            dn = tables["第 N 天"]
            active_days = int(((dn["new"] + dn["returning"]) > 0).sum())
            print(f"Day N retention: {active_days}/{len(dn)} active days | new={dn['new'].sum()}, returning={dn['returning'].sum()}")
        if "網頁標題與畫面類別" in tables:
            p = tables["網頁標題與畫面類別"]
            print(f"Pages: {len(p)} rows, total PV={p['瀏覽'].sum()}, total events={p['事件計數'].sum()}")
            print("Top 15 pages:\n", p.head(15).to_string(index=False))
            high_bounce = p[(p["跳出率"] >= 0.7) & (p["瀏覽"] >= 10)]
            if not high_bounce.empty:
                print("High-bounce (>=70%, PV>=10):\n", high_bounce.to_string(index=False))
        if "工作階段來源/媒介" in tables:
            ss = tables["工作階段來源/媒介"]
            print(f"Session sources (total={ss['工作階段'].sum()}):\n", ss.to_string(index=False))
        if "平台" in tables:
            print("Key Events (平台):\n", tables["平台"].to_string(index=False))
        else:
            print("Key Events (平台): EMPTY / NO DATA")
        if "城市" in tables:
            c = tables["城市"]
            print(f"Cities ({len(c)} total), Top 20:\n", c.head(20).to_string(index=False))

    for df_path in dl_files:
        print(f"\n[Item Views] {os.path.basename(df_path)}")
        df = parse_item_views_csv(df_path)
        print(f"Total views: {df['已看過的商品數'].sum()} across {df['項目名稱'].nunique()} unique items")
        tw = df[df["國家/地區"] == "Taiwan"]
        print(f"Taiwan views: {tw['已看過的商品數'].sum()} ({tw['已看過的商品數'].sum() / max(df['已看過的商品數'].sum(), 1) * 100:.1f}%)")
        if not tw.empty:
            print("Taiwan by Region:\n", tw.groupby("區域")["已看過的商品數"].sum().sort_values(ascending=False).to_string())
            print("Taiwan Top 15 Items:\n", tw.groupby("項目名稱")["已看過的商品數"].sum().sort_values(ascending=False).head(15).to_string())
            print("Taiwan Item x District (>=2 views):\n", tw[tw["已看過的商品數"] >= 2].sort_values("已看過的商品數", ascending=False).to_string(index=False))

    for xf in gsc_files:
        print(f"\n[GSC] {os.path.basename(xf)}")
        ch = pd.read_excel(xf, sheet_name="圖表")
        print(f"Days: {len(ch)} ({ch['日期'].min()} to {ch['日期'].max()}) | Clicks={ch['點擊'].sum()}, Impr={ch['曝光'].sum()}, CTR={ch['點擊'].sum()/max(ch['曝光'].sum(),1)*100:.2f}%, AvgPos={ch['排名'].mean():.2f}")
        co = pd.read_excel(xf, sheet_name="國家_地區")
        tw_co = co[co["國家/地區"] == "台灣"]
        if not tw_co.empty:
            print(f"Taiwan GSC (click share={tw_co['點擊'].values[0]/max(co['點擊'].sum(),1)*100:.1f}%):\n", tw_co.to_string(index=False))
        q = pd.read_excel(xf, sheet_name="查詢")
        print("Top 10 queries by clicks:\n", q.sort_values(["點擊", "曝光"], ascending=[False, False]).head(10).to_string(index=False))
        print("Top 10 zero-click queries by impressions:\n", q[q["點擊"] == 0].sort_values("曝光", ascending=False).head(10).to_string(index=False))


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python analyze_traffic.py <folder1> [<folder2> ...]")
        sys.exit(1)
    for arg in sys.argv[1:]:
        analyze_folder(arg)
