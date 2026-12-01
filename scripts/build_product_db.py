# -*- coding: utf-8 -*-
"""
自動從 attech0824/json/ 各資料夾萃取並建立獨立的 SQLite product.db
包含：
  - dorfketal
  - kuller
  - mpi
  - orion
  - others
"""

import os
import sys
import glob
import json
import sqlite3
from datetime import datetime

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ATTECH_DIR = os.path.dirname(SCRIPT_DIR)
WORKSPACE_ROOT = os.path.dirname(ATTECH_DIR)

JSON_BASE = os.path.join(ATTECH_DIR, 'json')
DB_DIR = os.path.join(ATTECH_DIR, 'database')
os.makedirs(DB_DIR, exist_ok=True)

TARGET_DB = os.path.join(DB_DIR, 'product.db')
ROOT_COPY_DB = os.path.join(WORKSPACE_ROOT, 'product.db')

FOLDERS = ['dorfketal', 'kuller', 'mpi', 'orion', 'others']
EXCLUDE_FILES = {'mpiall copy.json', 'test.json'}

def init_database(conn):
    cur = conn.cursor()
    cur.execute("PRAGMA foreign_keys = ON;")
    
    # 1. 產品主表 (Master Unified Catalog)
    cur.execute("""
    CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        erp_no TEXT,                         -- ERP 編號 (如 A066, B001)
        brand TEXT NOT NULL,                 -- 原廠/品牌 (dorfketal, kuller, mpi, orion, others)
        product_name TEXT NOT NULL,          -- 品名規格 (如 Unilink 4100, Tyzor TnBT)
        category_letter TEXT,                -- 分類字母 (A ~ H)
        cas_no TEXT,                         -- CAS 號碼
        packaging_spec TEXT,                 -- 包裝規格
        appearance TEXT,                     -- 外觀描述
        composition_zh TEXT,                 -- 中文化學組成
        composition_en TEXT,                 -- 英文化學組成
        chemical_component TEXT,             -- 化學成分
        OH_value REAL,                       -- 羥值
        acid_value REAL,                     -- 酸值
        website TEXT,                        -- 官方連結
        tech_data_url TEXT,                  -- 技術文件網址
        categories JSON,                     -- 所屬分類標籤列表 (JSON Array)
        source_files JSON,                   -- 來源檔案列表 (JSON Array)
        typical_properties JSON,             -- 物性參數 (密度、固含量、熔點等)
        applications JSON,                   -- 應用領域 (塗料、油墨、彈性體等)
        compliance JSON,                     -- 合規資訊 (REACH, RoHS, FDA, UN No)
        performance_ratings JSON,            -- 性能評分
        rating_descriptions_zh JSON,         -- 評分中文說明
        rating_descriptions_en JSON,         -- 評分英文說明
        pims_synced_at TEXT,                 -- PIMS 同步時間
        raw_data JSON,                       -- 原始完整資料備份 (JSON)
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    """)

    # 2. 原始檔案記錄表 (Raw File Items - 1:1 保持每份 JSON 原始紀錄)
    cur.execute("""
    CREATE TABLE IF NOT EXISTS product_file_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id INTEGER REFERENCES products(id) ON DELETE CASCADE,
        brand TEXT NOT NULL,
        folder_name TEXT NOT NULL,
        file_name TEXT NOT NULL,
        rel_path TEXT NOT NULL,
        item_index INTEGER NOT NULL,
        product_name TEXT NOT NULL,
        erp_no TEXT,
        raw_json JSON NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    """)

    # 3. 分類/檔案維度主表 (Categories / Source Files)
    cur.execute("""
    CREATE TABLE IF NOT EXISTS categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        brand TEXT NOT NULL,
        folder_name TEXT NOT NULL,
        file_name TEXT NOT NULL,
        rel_path TEXT NOT NULL UNIQUE,
        category_name TEXT NOT NULL,
        product_count INTEGER DEFAULT 0
    );
    """)

    # 4. 產品與分類多對多對照表 (Product Category Map)
    cur.execute("""
    CREATE TABLE IF NOT EXISTS product_category_map (
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
        category_name TEXT NOT NULL,
        rel_path TEXT NOT NULL,
        PRIMARY KEY (product_id, category_id)
    );
    """)

    # 5. 建立核心索引
    cur.execute("CREATE INDEX IF NOT EXISTS idx_products_erp ON products(erp_no);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_products_name ON products(product_name);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_products_brand ON products(brand);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_products_cas ON products(cas_no);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_file_items_path ON product_file_items(rel_path);")

    # 6. 便捷檢視表：產品精簡總覽 (View)
    cur.execute("DROP VIEW IF EXISTS v_products_summary;")
    cur.execute("""
    CREATE VIEW v_products_summary AS
    SELECT 
        p.id,
        p.erp_no,
        p.brand,
        p.product_name,
        p.category_letter,
        p.cas_no,
        p.packaging_spec,
        p.appearance,
        json_extract(p.compliance, '$.reach') AS reach,
        json_extract(p.compliance, '$.rohs') AS rohs,
        json_extract(p.compliance, '$.fda') AS fda,
        json_extract(p.compliance, '$.un_no') AS un_no,
        json_extract(p.compliance, '$.dg_class') AS dg_class,
        p.source_files
    FROM products p;
    """)

    # 7. 便捷檢視表：法規與合規總覽 (View)
    cur.execute("DROP VIEW IF EXISTS v_products_compliance;")
    cur.execute("""
    CREATE VIEW v_products_compliance AS
    SELECT 
        p.id,
        p.erp_no,
        p.brand,
        p.product_name,
        p.cas_no,
        json_extract(p.compliance, '$.reach') AS reach,
        json_extract(p.compliance, '$.rohs') AS rohs,
        json_extract(p.compliance, '$.fda') AS fda,
        json_extract(p.compliance, '$.pfoa_pfos') AS pfoa_pfos,
        json_extract(p.compliance, '$.un_no') AS un_no,
        json_extract(p.compliance, '$.dg_class') AS dg_class
    FROM products p
    WHERE p.compliance IS NOT NULL AND p.compliance != '{}';
    """)

    conn.commit()

def build_database():
    print(f"📦 開始建置獨立產品資料庫: {TARGET_DB}")
    if os.path.exists(TARGET_DB):
        os.remove(TARGET_DB)

    conn = sqlite3.connect(TARGET_DB)
    init_database(conn)
    cur = conn.cursor()

    master_products = {}  # mkey -> dict
    file_records = []     # raw items
    category_meta = {}    # rel_path -> info

    # 掃描指定目錄
    for folder in FOLDERS:
        fpath = os.path.join(JSON_BASE, folder)
        if not os.path.exists(fpath):
            continue
        
        for jf in glob.glob(os.path.join(fpath, '*.json')):
            fname = os.path.basename(jf)
            if fname in EXCLUDE_FILES:
                continue

            rel_path = f"{folder}/{fname}"
            cat_name = os.path.splitext(fname)[0].replace('_', ' ').title()

            with open(jf, 'r', encoding='utf-8') as f:
                items = json.load(f)

            category_meta[rel_path] = {
                'brand': folder,
                'folder_name': folder,
                'file_name': fname,
                'rel_path': rel_path,
                'category_name': cat_name,
                'product_count': len(items)
            }

            for idx, item in enumerate(items):
                pname = (item.get('product_name') or '').strip()
                erp = (item.get('erp_no') or '').strip() if item.get('erp_no') else None
                brand = folder
                if folder == 'others' and item.get('brand_code'):
                    brand = item.get('brand_code').strip()

                file_records.append({
                    'brand': brand,
                    'folder_name': folder,
                    'file_name': fname,
                    'rel_path': rel_path,
                    'item_index': idx,
                    'product_name': pname,
                    'erp_no': erp,
                    'raw_json': item
                })

                # 建立 Master 合併 Key: (brand, product_name)
                mkey = (brand.lower(), pname.lower())
                if mkey not in master_products:
                    master_products[mkey] = {
                        'erp_no': erp,
                        'brand': brand,
                        'product_name': pname,
                        'category_letter': item.get('category_letter'),
                        'cas_no': item.get('cas_no'),
                        'packaging_spec': item.get('packaging_spec'),
                        'appearance': item.get('appearance'),
                        'composition_zh': item.get('composition_zh'),
                        'composition_en': item.get('composition_en'),
                        'chemical_component': item.get('chemical_component'),
                        'OH_value': item.get('OH_value'),
                        'acid_value': item.get('acid_value'),
                        'website': item.get('website'),
                        'tech_data_url': item.get('tech_data_url'),
                        'categories': list(item.get('featured_categories', [])) if isinstance(item.get('featured_categories'), list) else [],
                        'source_files': [rel_path],
                        'typical_properties': {},
                        'applications': {},
                        'compliance': {},
                        'performance_ratings': {},
                        'rating_descriptions_zh': {},
                        'rating_descriptions_en': {},
                        'pims_synced_at': item.get('pims_synced_at'),
                        'raw_data': item
                    }
                else:
                    m = master_products[mkey]
                    if rel_path not in m['source_files']:
                        m['source_files'].append(rel_path)
                    if not m['erp_no'] and erp:
                        m['erp_no'] = erp
                    if not m['cas_no'] and item.get('cas_no'):
                        m['cas_no'] = item.get('cas_no')
                    if not m['packaging_spec'] and item.get('packaging_spec'):
                        m['packaging_spec'] = item.get('packaging_spec')
                    if not m['appearance'] and item.get('appearance'):
                        m['appearance'] = item.get('appearance')
                    if not m['category_letter'] and item.get('category_letter'):
                        m['category_letter'] = item.get('category_letter')
                    if not m['pims_synced_at'] and item.get('pims_synced_at'):
                        m['pims_synced_at'] = item.get('pims_synced_at')
                    
                    # 合併 categories
                    if isinstance(item.get('featured_categories'), list):
                        for c in item['featured_categories']:
                            if c not in m['categories']:
                                m['categories'].append(c)

                # 合併巢狀物性與屬性字典
                m = master_products[mkey]
                for prop_field in ['typical_properties', 'applications', 'compliance', 
                                   'performance_ratings', 'rating_descriptions_zh', 'rating_descriptions_en']:
                    val = item.get(prop_field)
                    if isinstance(val, dict):
                        m[prop_field].update(val)

    # 1. 寫入 categories 表
    cat_id_map = {}  # rel_path -> id
    for rel_path, cinfo in category_meta.items():
        cur.execute("""
        INSERT INTO categories (brand, folder_name, file_name, rel_path, category_name, product_count)
        VALUES (?, ?, ?, ?, ?, ?)
        """, (cinfo['brand'], cinfo['folder_name'], cinfo['file_name'], cinfo['rel_path'], cinfo['category_name'], cinfo['product_count']))
        cat_id_map[rel_path] = cur.lastrowid

    # 2. 寫入 products 主表
    prod_id_map = {}  # mkey -> id
    for mkey, m in master_products.items():
        cur.execute("""
        INSERT INTO products (
            erp_no, brand, product_name, category_letter, cas_no, packaging_spec,
            appearance, composition_zh, composition_en, chemical_component,
            OH_value, acid_value, website, tech_data_url, categories, source_files,
            typical_properties, applications, compliance, performance_ratings,
            rating_descriptions_zh, rating_descriptions_en, pims_synced_at, raw_data
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            m['erp_no'], m['brand'], m['product_name'], m['category_letter'], m['cas_no'], m['packaging_spec'],
            m['appearance'], m['composition_zh'], m['composition_en'], m['chemical_component'],
            m['OH_value'], m['acid_value'], m['website'], m['tech_data_url'],
            json.dumps(m['categories'], ensure_ascii=False),
            json.dumps(m['source_files'], ensure_ascii=False),
            json.dumps(m['typical_properties'], ensure_ascii=False),
            json.dumps(m['applications'], ensure_ascii=False),
            json.dumps(m['compliance'], ensure_ascii=False),
            json.dumps(m['performance_ratings'], ensure_ascii=False),
            json.dumps(m['rating_descriptions_zh'], ensure_ascii=False),
            json.dumps(m['rating_descriptions_en'], ensure_ascii=False),
            m['pims_synced_at'],
            json.dumps(m['raw_data'], ensure_ascii=False)
        ))
        prod_id_map[mkey] = cur.lastrowid

    # 3. 寫入 product_category_map 表
    for mkey, m in master_products.items():
        pid = prod_id_map[mkey]
        for rel_path in m['source_files']:
            cid = cat_id_map.get(rel_path)
            if cid:
                cname = category_meta[rel_path]['category_name']
                cur.execute("""
                INSERT OR IGNORE INTO product_category_map (product_id, category_id, category_name, rel_path)
                VALUES (?, ?, ?, ?)
                """, (pid, cid, cname, rel_path))

    # 4. 寫入 product_file_items 表
    for rec in file_records:
        mkey = (rec['brand'].lower(), rec['product_name'].lower())
        pid = prod_id_map.get(mkey)
        cur.execute("""
        INSERT INTO product_file_items (
            product_id, brand, folder_name, file_name, rel_path, item_index, product_name, erp_no, raw_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            pid, rec['brand'], rec['folder_name'], rec['file_name'], rec['rel_path'],
            rec['item_index'], rec['product_name'], rec['erp_no'],
            json.dumps(rec['raw_json'], ensure_ascii=False)
        ))

    conn.commit()

    # 統計驗證
    cur.execute("SELECT count(*) FROM products")
    total_master = cur.fetchone()[0]

    cur.execute("SELECT count(*) FROM products WHERE erp_no IS NOT NULL AND erp_no != ''")
    total_with_erp = cur.fetchone()[0]

    cur.execute("SELECT count(*) FROM product_file_items")
    total_file_items = cur.fetchone()[0]

    cur.execute("SELECT count(*) FROM categories")
    total_cats = cur.fetchone()[0]

    conn.close()

    # 同步複製一份至工作區根目錄供隨時取用
    import shutil
    shutil.copyfile(TARGET_DB, ROOT_COPY_DB)

    print("\n✅ 資料庫建置完成！")
    print(f"📍 主要存放位置: {TARGET_DB}")
    print(f"📍 根目錄同步份: {ROOT_COPY_DB}")
    print(f"📊 統計摘要:")
    print(f"   - 來源分類/檔案數量: {total_cats} 份")
    print(f"   - 原始各檔紀錄總計: {total_file_items} 筆 (product_file_items)")
    print(f"   - 統一主產品清單:   {total_master} 筆 (products, 經智慧去重與規格合併)")
    print(f"   - 已關聯 ERP 編號:  {total_with_erp} 筆")

if __name__ == '__main__':
    build_database()

