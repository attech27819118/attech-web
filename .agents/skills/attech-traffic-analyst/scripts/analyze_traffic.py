#!/usr/bin/env python3
"""Deterministic parser for ATTech GA4, GSC (CSV or XLSX), and PostHog raw exports.
Automatically filters Pure Taiwan external traffic (excluding overseas & Beitun District HQ)
and flags bot/crawler anomalies.
"""

import csv
import glob
import io
import os
import sys
import pandas as pd

# Taiwan administrative districts (EXCLUDING Beitun District which is ATTech HQ internal traffic)
EXCLUDED_INTERNAL_CITIES = {"Beitun District"}

TW_DISTRICTS = {
    "Da’an District": ("台北大安區", "北北基"),
    "Da'an District": ("台北大安區", "北北基"),
    "Zhongshan District": ("中山區（台北/基隆）", "北北基"),
    "Zhongzheng District": ("中正區（台北/基隆）", "北北基"),
    "Neihu District": ("台北內湖區", "北北基"),
    "Songshan District": ("台北松山區", "北北基"),
    "Shilin District": ("台北士林區", "北北基"),
    "Xinyi District": ("台北信義區", "北北基"),
    "Beitou District": ("台北北投區", "北北基"),
    "Datong District": ("台北大同區", "北北基"),
    "Wanhua District": ("台北萬華區", "北北基"),
    "Wenshan District": ("台北文山區", "北北基"),
    "Nangang District": ("台北南港區", "北北基"),
    "Banqiao District": ("新北板橋區", "北北基"),
    "Sanchong District": ("新北三重區", "北北基"),
    "Xinzhuang District": ("新北新莊區", "北北基"),
    "Zhonghe District": ("新北中和區", "北北基"),
    "Yonghe District": ("新北永和區", "北北基"),
    "Xindian District": ("新北新店區", "北北基"),
    "Tucheng District": ("新北土城區", "北北基"),
    "Luzhou District": ("新北蘆洲區", "北北基"),
    "Shulin District": ("新北樹林區", "北北基"),
    "Tamsui District": ("新北淡水區", "北北基"),
    "Linkou District": ("新北林口區", "北北基"),
    "Sanxia District": ("新北三峽區", "北北基"),
    "Wugu District": ("新北五股區", "北北基"),
    "Taishan District": ("新北泰山區", "北北基"),
    "Xizhi District": ("新北汐止區", "北北基"),
    "Zhongli District": ("桃園中壢區", "桃竹苗"),
    "Taoyuan District": ("桃園區", "桃竹苗"),
    "Guishan District": ("桃園龜山區", "桃竹苗"),
    "Guanyin District": ("桃園觀音區", "桃竹苗"),
    "Yangmei District": ("桃園楊梅區", "桃竹苗"),
    "Dayuan District": ("桃園大園區", "桃竹苗"),
    "Pingzhen District": ("桃園平鎮區", "桃竹苗"),
    "Bade District": ("桃園八德區", "桃竹苗"),
    "Longtan District": ("桃園龍潭區", "桃竹苗"),
    "Daxi District": ("桃園大溪區", "桃竹苗"),
    "Luzhu District": ("桃園蘆竹 / 高雄路竹區", "桃竹苗"),
    "Hukou Township": ("新竹湖口鄉", "桃竹苗"),
    "Xiangshan District": ("新竹香山區", "桃竹苗"),
    "Zhubei City": ("新竹竹北市", "桃竹苗"),
    "Zhunan Township": ("苗栗竹南鎮", "桃竹苗"),
    "Toufen City": ("苗栗頭份市", "桃竹苗"),
    "Xitun District": ("台中西屯區", "中彰投"),
    "Nantun District": ("台中南屯區", "中彰投"),
    "Taiping District": ("台中太平區", "中彰投"),
    "Dali District": ("台中大里區", "中彰投"),
    "Fengyuan District": ("台中豐原區", "中彰投"),
    "Shalu District": ("台中沙鹿區", "中彰投"),
    "Wuqi District": ("台中梧棲區", "中彰投"),
    "Wuri District": ("台中烏日區", "中彰投"),
    "Tanzi District": ("台中潭子區", "中彰投"),
    "Daya District": ("台中大雅區", "中彰投"),
    "Changhua City": ("彰化市", "中彰投"),
    "Yuanlin City": ("彰化員林市", "中彰投"),
    "Lukang Township": ("彰化鹿港鎮", "中彰投"),
    "Beidou Township": ("彰化北斗鎮", "中彰投"),
    "Xihu Township": ("彰化溪湖 / 苗栗西湖", "中彰投"),
    "Nantou City": ("南投市", "中彰投"),
    "Douliu City": ("雲林斗六市", "雲嘉南"),
    "Minxiong Township": ("嘉義民雄鄉", "雲嘉南"),
    "Yongkang District": ("台南永康區", "雲嘉南"),
    "West Central District": ("台南中西區", "雲嘉南"),
    "Anping District": ("台南安平區", "雲嘉南"),
    "Annan District": ("台南安南區", "雲嘉南"),
    "Rende District": ("台南仁德區", "雲嘉南"),
    "Shanhua District": ("台南善化區", "雲嘉南"),
    "Sanmin District": ("高雄三民區", "高屏"),
    "Lingya District": ("高雄苓雅區", "高屏"),
    "Zuoying District": ("高雄左營區", "高屏"),
    "Fengshan District": ("高雄鳳山區", "高屏"),
    "Qianzhen District": ("高雄前鎮區", "高屏"),
    "Nanzi District": ("高雄楠梓區", "高屏"),
    "Gushan District": ("高雄鼓山區", "高屏"),
    "Xiaogang District": ("高雄小港區", "高屏"),
    "Renwu District": ("高雄仁武區", "高屏"),
    "Pingtung City": ("屏東市", "高屏"),
    "Jiaoxi Township": ("宜蘭礁溪鄉", "宜花東"),
    "Yilan City": ("宜蘭市", "宜花東"),
    "Hualien City": ("花蓮市", "宜花東"),
    "East District": ("東區（台中/新竹/台南/嘉義）", "跨縣市同名區"),
    "North District": ("北區（台中/新竹/台南）", "跨縣市同名區"),
    "West District": ("西區（台中/嘉義）", "跨縣市同名區"),
    "South District": ("南區（台中/台南）", "跨縣市同名區"),
    "Central District": ("中區（台中）", "跨縣市同名區"),
}


def parse_ga4_csv(path: str) -> dict:
    with open(path, "r", encoding="utf-8-sig") as f:
        lines = [l.rstrip("\r\n") for l in f]
    sections, cur = [], None
    date_range = {}
    for l in lines:
        if l.startswith("# 開始日期："):
            date_range["start"] = l.split("：")[-1].strip()
            if cur is not None:
                sections.append(cur)
            cur = []
        elif l.startswith("# 結束日期："):
            date_range["end"] = l.split("：")[-1].strip()
        elif not l.startswith("#") and cur is not None and l.strip() != "":
            cur.append(l)
    if cur is not None:
        sections.append(cur)
    dfs = {"_date_range": date_range}
    for idx, sec in enumerate(sections):
        if len(sec) >= 2:
            df = pd.read_csv(io.StringIO("\n".join(sec)))
            dfs[df.columns[0]] = df
        elif len(sec) == 1:
            dfs[f"empty_{idx}"] = sec[0]
    return dfs


def parse_item_views_csv(path: str) -> pd.DataFrame:
    with open(path, "r", encoding="utf-8-sig") as f:
        lines = [l.rstrip("\r\n") for l in f if not l.startswith("#") and l.strip() != ""]
    if not lines:
        return pd.DataFrame()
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


def analyze_ga4(folder: str):
    ga4_files = sorted(glob.glob(os.path.join(folder, "報表數據匯報*.csv")))
    for gf in ga4_files:
        print(f"\n[GA4] {os.path.basename(gf)}")
        tables = parse_ga4_csv(gf)
        dr = tables.get("_date_range", {})
        if dr:
            print(f"Date Range: {dr.get('start', '?')} ~ {dr.get('end', '?')}")
        if "活躍使用者" in tables:
            print("Overview (Raw All Countries):\n", tables["活躍使用者"].to_string(index=False))
        if "第 N 天" in tables:
            dn = tables["第 N 天"]
            active_days = int(((dn["new"] + dn["returning"]) > 0).sum())
            print(f"Day N: {active_days}/{len(dn)} active days | new={dn['new'].sum()}, returning={dn['returning'].sum()}")
            # Detect spike days (>3x median)
            med = max(dn["new"].median(), 1)
            spikes = dn[dn["new"] >= med * 3]
            if not spikes.empty:
                print(f"  [!] New-user spike days (>=3x median {med:.0f}): {len(spikes)} days (max={spikes['new'].max()})")
        if "工作階段來源/媒介" in tables:
            ss = tables["工作階段來源/媒介"]
            print(f"Session Sources (total={ss['工作階段'].sum()}):\n", ss.to_string(index=False))
        if "平台" in tables:
            print("Key Events:\n", tables["平台"].to_string(index=False))
        else:
            print("Key Events: EMPTY / NO DATA")
        if "城市" in tables:
            c = tables["城市"]
            total_city_users = int(c["活躍使用者"].sum())
            beitun = int(c[c["城市"].isin(EXCLUDED_INTERNAL_CITIES)]["活躍使用者"].sum())
            tw_ext = c[c["城市"].isin(TW_DISTRICTS.keys())].copy()
            tw_ext_sum = int(tw_ext["活躍使用者"].sum())
            overseas_sum = total_city_users - tw_ext_sum - beitun
            print(
                f"City Breakdown (Filtered): Taiwan External={tw_ext_sum} ({len(tw_ext)} districts) "
                f"| Excluded Beitun={beitun} | Overseas/Other={overseas_sum} ({overseas_sum/max(total_city_users,1)*100:.1f}%)"
            )
            if overseas_sum / max(total_city_users, 1) > 0.5:
                print("  [!] WARNING: >50% traffic is overseas — likely crawler/bot noise. Use Pure Taiwan figures!")
            tw_ext["中文區名"] = tw_ext["城市"].map(lambda x: TW_DISTRICTS[x][0])
            tw_ext["區域"] = tw_ext["城市"].map(lambda x: TW_DISTRICTS[x][1])
            print("Top 15 Taiwan External Districts (excl. Beitun):\n", tw_ext[["中文區名", "區域", "城市", "活躍使用者"]].head(15).to_string(index=False))


def analyze_item_views(folder: str):
    dl_files = sorted(
        set(glob.glob(os.path.join(folder, "download*.csv")) + glob.glob(os.path.join(folder, "*-1.csv")))
    )
    for df_path in dl_files:
        if "報表數據匯報" in os.path.basename(df_path):
            continue
        df = parse_item_views_csv(df_path)
        if df.empty or "已看過的商品數" not in df.columns:
            continue
        print(f"\n[GA4 Item Views] {os.path.basename(df_path)}")
        tw = df[(df["國家/地區"] == "Taiwan") & (~df["城市"].isin(EXCLUDED_INTERNAL_CITIES))]
        beitun_views = int(df[df["城市"].isin(EXCLUDED_INTERNAL_CITIES)]["已看過的商品數"].sum())
        print(
            f"Total views={df['已看過的商品數'].sum()} | Taiwan External={tw['已看過的商品數'].sum()} "
            f"({tw['項目名稱'].nunique()} SKUs) | Excluded Beitun={beitun_views}"
        )
        if not tw.empty:
            print("Taiwan Top 15 SKUs:\n", tw.groupby("項目名稱")["已看過的商品數"].sum().sort_values(ascending=False).head(15).to_string())


def analyze_gsc(folder: str):
    # Mode A: Split CSVs (圖表.csv, 國家_地區.csv, 網頁.csv, 查詢.csv, 裝置.csv)
    chart_csv = os.path.join(folder, "圖表.csv")
    country_csv = os.path.join(folder, "國家_地區.csv")
    pages_csv = os.path.join(folder, "網頁.csv")
    queries_csv = os.path.join(folder, "查詢.csv")
    device_csv = os.path.join(folder, "裝置.csv")

    if os.path.exists(chart_csv) and os.path.exists(country_csv):
        print("\n[GSC - Split CSVs]")
        ch = pd.read_csv(chart_csv)
        co = pd.read_csv(country_csv)
        tw = co[co["國家/地區"] == "台灣"]
        print(f"Days: {len(ch)} ({ch['日期'].min()} ~ {ch['日期'].max()}) | All Clicks={ch['點擊'].sum()}, Impr={ch['曝光'].sum()}")
        if not tw.empty:
            tw_c = int(tw["點擊"].values[0])
            tw_i = int(tw["曝光"].values[0])
            print(f"Taiwan GSC (click share={tw_c/max(co['點擊'].sum(),1)*100:.1f}%): Clicks={tw_c}, Impr={tw_i}, CTR={tw['點閱率'].values[0]}, Pos={tw['排名'].values[0]}")
        if os.path.exists(device_csv):
            print("Devices:\n", pd.read_csv(device_csv).to_string(index=False))
        if os.path.exists(pages_csv):
            pg = pd.read_csv(pages_csv)
            print(f"Pages: {len(pg)} indexed with impressions, {(pg['點擊'] > 0).sum()} with clicks")
            print("Top 12 Pages:\n", pg.head(12).to_string(index=False))
        if os.path.exists(queries_csv):
            q = pd.read_csv(queries_csv)
            print("Top 10 Queries by Clicks:\n", q.head(10).to_string(index=False))
            print("Top 10 Zero-Click High-Impression Queries:\n", q[q["點擊"] == 0].sort_values("曝光", ascending=False).head(10).to_string(index=False))
        return

    # Mode B: Single XLSX (*Performance-on-Search*.xlsx or YYYYMMDD.xlsx)
    xlsx_files = sorted(glob.glob(os.path.join(folder, "*.xlsx")))
    for xf in xlsx_files:
        try:
            xl = pd.ExcelFile(xf)
            if "國家_地區" not in xl.sheet_names:
                continue
        except Exception:
            continue
        print(f"\n[GSC - XLSX] {os.path.basename(xf)}")
        ch = pd.read_excel(xf, sheet_name="圖表")
        co = pd.read_excel(xf, sheet_name="國家_地區")
        tw = co[co["國家/地區"] == "台灣"]
        print(f"Days: {len(ch)} ({ch['日期'].min()} ~ {ch['日期'].max()}) | All Clicks={ch['點擊'].sum()}, Impr={ch['曝光'].sum()}")
        if not tw.empty:
            print("Taiwan GSC:\n", tw.to_string(index=False))


def analyze_posthog(folder: str):
    geo = os.path.join(folder, "geography-world-map.csv")
    ch = os.path.join(folder, "traffic-sources-channels.csv")
    frust = os.path.join(folder, "frustrating-pages.csv")
    if not (os.path.exists(geo) or os.path.exists(ch)):
        return
    print("\n[PostHog]")
    if os.path.exists(geo):
        df = pd.read_csv(geo)
        tw = int(df[df["Country"] == "TW"]["Visitors"].sum())
        tot = int(df["Visitors"].sum())
        print(f"Geography: TW={tw} ({tw/max(tot,1)*100:.1f}%) / Total={tot} | Top 5: " + ", ".join(f"{r.Country}:{r.Visitors}" for r in df.head(5).itertuples()))
    if os.path.exists(ch):
        print("Channels:\n", pd.read_csv(ch).to_string(index=False))
    if os.path.exists(frust):
        print("Frustrating Pages:\n", pd.read_csv(frust).to_string(index=False))


def analyze_folder(folder: str):
    print(f"\n==================== {os.path.basename(folder)} ====================")
    analyze_ga4(folder)
    analyze_item_views(folder)
    analyze_gsc(folder)
    analyze_posthog(folder)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python analyze_traffic.py <folder1> [<folder2> ...]")
        sys.exit(1)
    for arg in sys.argv[1:]:
        analyze_folder(arg)
