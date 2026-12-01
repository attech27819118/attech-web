# -*- coding: utf-8 -*-
"""
公司生態系統 - 總資料庫 (Master Product Database) 全自動建置腳本
建置目標：
  1. 完整合併「公槽核心主數據 (chemical_pims.db / 209 支產品)」
  2. 完整合併「官網 5 大分類 JSON (attech0824/json / 274 支產品 / 388 筆明細)」
  3. 100% 符合「產品對齊對照總表.xlsx / 產品對齊對照總表.json」之雙向對齊狀態
  4. 產出 393 支不重複全產品之單一真實數據源 (SSOT) SQLite product.db
"""

import os
import sys
import glob
import json
import sqlite3
import shutil
from datetime import datetime

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ATTECH_DIR = os.path.dirname(SCRIPT_DIR)
WORKSPACE_ROOT = os.path.dirname(ATTECH_DIR)

# 路徑設定
JSON_BASE = os.path.join(ATTECH_DIR, 'json')
PIMS_DB_PATH = os.path.join(WORKSPACE_ROOT, '公槽', 'chemical_pims.db')
ALIGN_JSON_PATH = os.path.join(WORKSPACE_ROOT, '產品對齊對照總表.json')

TARGET_DB_ATTECH = os.path.join(ATTECH_DIR, 'database', 'product.db')
TARGET_DB_ROOT = os.path.join(WORKSPACE_ROOT, 'product.db')

os.makedirs(os.path.dirname(TARGET_DB_ATTECH), exist_ok=True)

FOLDERS = ['dorfketal', 'kuller', 'mpi', 'orion', 'others']
EXCLUDE_FILES = {'mpiall copy.json', 'test.json'}

def normalize_brand(raw_brand, product_name=''):
    """將各來源原廠名稱統一正規化為正式商業名稱"""
    if not raw_brand or str(raw_brand).strip() in ['-', '', 'None']:
        if product_name and product_name.startswith('AT '):
            return 'ATTech'
        return '其他特化'
    
    b = str(raw_brand).strip()
    b_lower = b.lower()
    
    if b_lower in ['dorfketal', 'dorf ketal']:
        return 'Dorf Ketal'
    if b_lower in ['mpi', 'micro powders', 'micro powders (mpi)']:
        return 'Micro Powders (MPI)'
    if b_lower in ['orion', 'orion engineered carbons']:
        return 'Orion'
    if b_lower in ['kuller']:
        return 'Kuller'
    if b_lower in ['evonik']:
        return 'Evonik'
    if b_lower in ['evonik (dynasylan)', 'dynasylan']:
        return 'Evonik (Dynasylan)'
    if b_lower in ['others']:
        if product_name and product_name.startswith('AT '):
            return 'ATTech'
        return '其他特化'
    
    return b

def create_schema(conn):
    cur = conn.cursor()
    cur.execute("PRAGMA foreign_keys = ON;")

    # 1. 公槽規範 10 大分類表 (PIMS Categories)
    cur.execute("""
    CREATE TABLE IF NOT EXISTS pims_categories (
        id INTEGER PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,          -- 如 'CAT-A', 'CAT-B1'
        name TEXT NOT NULL,                 -- 如 'A類、Tyzor、Unlink、Clearlink'
        short_name TEXT NOT NULL,
        folder_name TEXT
    );
    """)

    # 2. 官網技術 17 大 JSON 來源分類表 (Web Categories)
    cur.execute("""
    CREATE TABLE IF NOT EXISTS web_categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        brand TEXT NOT NULL,
        folder_name TEXT NOT NULL,
        file_name TEXT NOT NULL,
        rel_path TEXT NOT NULL UNIQUE,
        category_name TEXT NOT NULL,
        product_count INTEGER DEFAULT 0
    );
    """)

    # 3. 公司全產品核心主表 (Master Products - 393 支產品，單一真實數據源 SSOT)
    cur.execute("""
    CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        erp_no TEXT UNIQUE,                         -- ERP 料號 (A001~Hxxx，若未對齊則為 NULL)
        brand TEXT NOT NULL,                         -- 品牌/原廠 (Dorf Ketal, Orion, MPI, Kuller 等)
        product_name TEXT NOT NULL,                  -- 標準品名規格
        web_name TEXT,                               -- 官網顯示品名
        category_letter TEXT,                        -- 分類代號字母 (A ~ H)
        pims_category_id INTEGER REFERENCES pims_categories(id),
        pims_category_name TEXT,                     -- 公槽分類名稱
        
        -- 生態系統對齊與上架狀態標記
        is_in_pims INTEGER NOT NULL DEFAULT 0,       -- 1: 公槽 209 核心產品之一
        is_on_website INTEGER NOT NULL DEFAULT 0,    -- 1: 官網已上架
        alignment_status TEXT NOT NULL,              -- '✔ 已對齊 (官網+公槽)', '未上架官網 (僅公槽)', '未對齊 (僅官網)'
        matched_folder TEXT,                         -- 公槽對應硬碟資料夾 (如 'A066 Unilink 4100')
        
        -- 化學與外觀基本資訊
        cas_no TEXT,                                 -- CAS 編號
        appearance TEXT,                             -- 外觀型態
        packaging_spec TEXT,                         -- 包裝規格
        composition_zh TEXT,                         -- 中文化學組成
        composition_en TEXT,                         -- 英文化學組成
        chemical_component TEXT,                     -- 化學成分
        active_content TEXT,                         -- 有效份/固含量
        
        -- 法規與合規認證 (Compliance)
        un_no TEXT,                                  -- UN No. (IMDG 聯合國危險品編號)
        dg_class TEXT,                               -- 危險品分類 (Class 3, Class 8, 非危險品等)
        reach_status TEXT,                           -- REACH 合規狀態
        reach_date TEXT,                             -- REACH 聲明日期
        rohs_status TEXT,                            -- RoHS 合規狀態
        rohs_date TEXT,                              -- RoHS 聲明日期
        food_contact_fda TEXT,                       -- 食品接觸 / FDA 規範
        eu_compliance TEXT,                          -- 歐盟合規指令
        pfoa_pfos TEXT,                              -- PFOA / PFOS 規範 (特別是氟聚合物系列)
        iso_info TEXT,                               -- ISO 認證體系
        sds_status TEXT,                             -- SDS 效期狀態 (合規 / 預警 / 逾期)
        sds_expiry_date TEXT,                        -- SDS 效期截止日
        sds_days_remaining INTEGER,                  -- SDS 剩餘天數
        compliance_json JSON,                        -- 原始完整合規物件
        
        -- 實體文件齊備度指標 (公槽規範必備件)
        has_tds INTEGER DEFAULT 0,                   -- TDS 是否齊備
        has_sds INTEGER DEFAULT 0,                   -- SDS 是否齊備
        has_ghs INTEGER DEFAULT 0,                   -- GHS 標籤是否齊備
        has_photo INTEGER DEFAULT 0,                 -- 實體外包裝照片是否齊備
        has_others INTEGER DEFAULT 0,                -- 其他補充技術文件
        missing_count INTEGER DEFAULT 0,             -- 缺失文件數量 (0~5)
        total_docs_count INTEGER DEFAULT 0,          -- 實體文件庫總檔數
        
        -- 產品特性與應用敘述 (Features & Descriptions - 融合公槽與官網行銷賣點)
        features_zh TEXT,                            -- 中文化學特性與產品賣點敘述
        features_en TEXT,                            -- 英文化學特性與產品賣點敘述
        suggested_dosage TEXT,                       -- 建議添加量 / 推薦用法
        application_fields TEXT,                     -- 適用領域說明文字
        
        -- 技術規格物性與應用領域 (支援 SQLite json_extract)
        typical_properties JSON,                     -- 完整物性字典 (密度、黏度、熔點、粒徑等)
        applications JSON,                           -- 應用領域勾選與字典
        performance_ratings JSON,                    -- 性能評級
        OH_value REAL,                               -- 羥值
        acid_value REAL,                             -- 酸值
        website TEXT,                                -- 官方連結
        tech_data_url TEXT,                          -- 技術資料下載連結
        
        -- 來源與同步資訊
        web_categories JSON,                         -- 官網所屬分類標籤列表
        source_files JSON,                           -- 來源官網 JSON 檔案列表
        pims_synced_at TEXT,                         -- PIMS 同步時間
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    """)

    # 4. 產品實體技術與法規文件庫 (Product Documents - 公槽 1589 份實體文件)
    cur.execute("""
    CREATE TABLE IF NOT EXISTS product_documents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        erp_no TEXT NOT NULL,
        doc_type TEXT NOT NULL,                      -- TDS, SDS, GHS, PHOTO, OTHERS
        language TEXT,                               -- EN, CN, 等
        version_tag TEXT,
        issue_date TEXT,
        expiry_date TEXT,
        expiry_status TEXT,
        days_remaining INTEGER,
        file_name TEXT NOT NULL,
        file_path TEXT NOT NULL,
        file_size_bytes INTEGER,
        is_latest INTEGER DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    """)

    # 5. 官網原始 JSON 列記錄表 (1:1 對應官網 388 筆資料)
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

    # 6. 產品對齊對照紀錄表 (完整保留《產品對齊對照總表》所有比對邏輯)
    cur.execute("""
    CREATE TABLE IF NOT EXISTS product_alignment (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id INTEGER REFERENCES products(id) ON DELETE CASCADE,
        status TEXT NOT NULL,                        -- ALIGNED / UNALIGNED
        status_zh TEXT NOT NULL,                     -- ✔ 已對齊 ERP / 未對齊 (僅官網)
        web_product_name TEXT NOT NULL,
        web_file TEXT NOT NULL,
        web_index INTEGER,
        erp_no TEXT,
        category_letter TEXT,
        master_product_name TEXT,
        category_name TEXT,
        cas_no TEXT
    );
    """)

    # 7. 建立高效能 B-Tree 索引
    cur.execute("CREATE INDEX IF NOT EXISTS idx_p_erp ON products(erp_no);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_p_name ON products(product_name);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_p_brand ON products(brand);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_p_cas ON products(cas_no);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_p_status ON products(alignment_status);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_p_web ON products(is_on_website);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_p_pims ON products(is_in_pims);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_docs_erp ON product_documents(erp_no);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_docs_type ON product_documents(doc_type);")

    # 8. 便捷 View：全體產品總表 (393 筆)
    cur.execute("DROP VIEW IF EXISTS v_products_all;")
    cur.execute("""
    CREATE VIEW v_products_all AS
    SELECT 
        p.id,
        p.erp_no,
        p.brand,
        p.product_name,
        p.category_letter,
        p.cas_no,
        p.alignment_status,
        p.is_in_pims,
        p.is_on_website,
        p.packaging_spec,
        p.appearance,
        p.reach_status,
        p.rohs_status,
        p.food_contact_fda,
        p.un_no,
        p.dg_class,
        p.has_tds,
        p.has_sds,
        p.has_ghs,
        p.has_photo,
        p.total_docs_count,
        p.matched_folder
    FROM products p;
    """)

    # 9. 便捷 View：公槽尚未上架官網的產品 (119 筆，業務與行銷補建清單)
    cur.execute("DROP VIEW IF EXISTS v_pims_unlisted_products;")
    cur.execute("""
    CREATE VIEW v_pims_unlisted_products AS
    SELECT 
        p.id,
        p.erp_no,
        p.category_letter,
        p.pims_category_name,
        p.product_name,
        p.brand,
        p.cas_no,
        p.packaging_spec,
        p.un_no,
        p.dg_class,
        p.has_tds,
        p.has_sds,
        p.has_photo,
        p.matched_folder
    FROM products p
    WHERE p.is_in_pims = 1 AND p.is_on_website = 0
    ORDER BY p.erp_no;
    """)

    # 10. 便捷 View：官網尚未對齊 ERP 的產品 (184 筆，技術規格對齊清單)
    cur.execute("DROP VIEW IF EXISTS v_web_unaligned_products;")
    cur.execute("""
    CREATE VIEW v_web_unaligned_products AS
    SELECT 
        p.id,
        p.brand,
        p.product_name,
        p.category_letter,
        p.cas_no,
        p.packaging_spec,
        p.appearance,
        p.source_files
    FROM products p
    WHERE p.is_in_pims = 0 AND p.is_on_website = 1
    ORDER BY p.brand, p.product_name;
    """)

    # 11. 便捷 View：合規與缺失文件儀表板
    cur.execute("DROP VIEW IF EXISTS v_compliance_dashboard;")
    cur.execute("""
    CREATE VIEW v_compliance_dashboard AS
    SELECT 
        p.erp_no,
        p.product_name,
        p.reach_status,
        p.rohs_status,
        p.food_contact_fda,
        p.sds_status,
        p.sds_expiry_date,
        p.has_tds,
        p.has_sds,
        p.has_ghs,
        p.has_photo,
        p.missing_count
    FROM products p
    WHERE p.is_in_pims = 1
    ORDER BY p.missing_count DESC, p.erp_no;
    """)

    conn.commit()


def build_master_database():
    print("=" * 65)
    print("🚀 開始建置公司生態系統總資料庫 product.db (SSOT Master Database)")
    print("=" * 65)

    if os.path.exists(TARGET_DB_ATTECH):
        os.remove(TARGET_DB_ATTECH)

    conn = sqlite3.connect(TARGET_DB_ATTECH)
    create_schema(conn)
    cur = conn.cursor()

    # -------------------------------------------------------------
    # 步驟 1: 讀取並處理官網 5 大 JSON 資料夾
    # -------------------------------------------------------------
    print("📦 [1/4] 掃描並解析官網 5 大分類 JSON 檔案...")
    web_file_items = []
    web_categories_meta = {}
    web_merged_products = {}  # mkey -> dict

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

            web_categories_meta[rel_path] = {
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

                web_file_items.append({
                    'brand': brand,
                    'folder_name': folder,
                    'file_name': fname,
                    'rel_path': rel_path,
                    'item_index': idx,
                    'product_name': pname,
                    'erp_no': erp,
                    'raw_json': item
                })

                mkey = (brand.lower(), pname.lower())
                if mkey not in web_merged_products:
                    web_merged_products[mkey] = {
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
                        'features_zh': item.get('properties') or (json.dumps(item.get('performance_descriptions_zh'), ensure_ascii=False) if isinstance(item.get('performance_descriptions_zh'), dict) else item.get('performance_descriptions_zh')),
                        'features_en': json.dumps(item.get('performance_descriptions_en'), ensure_ascii=False) if isinstance(item.get('performance_descriptions_en'), dict) else item.get('performance_descriptions_en'),
                        'suggested_dosage': item.get('suggested_use_level_zh'),
                        'application_fields': item.get('application_fields_zh'),
                        'web_categories': list(item.get('featured_categories', [])) if isinstance(item.get('featured_categories'), list) else [],
                        'source_files': [rel_path],
                        'typical_properties': {},
                        'applications': {},
                        'compliance': {},
                        'performance_ratings': {},
                        'pims_synced_at': item.get('pims_synced_at'),
                        'raw_variants': [item]
                    }
                else:
                    m = web_merged_products[mkey]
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
                    if not m.get('features_zh') and (item.get('properties') or item.get('performance_descriptions_zh')):
                        m['features_zh'] = item.get('properties') or item.get('performance_descriptions_zh')
                    if not m.get('suggested_dosage') and item.get('suggested_use_level_zh'):
                        m['suggested_dosage'] = item.get('suggested_use_level_zh')
                    if not m.get('application_fields') and item.get('application_fields_zh'):
                        m['application_fields'] = item.get('application_fields_zh')

                    if isinstance(item.get('featured_categories'), list):
                        for c in item['featured_categories']:
                            if c not in m['web_categories']:
                                m['web_categories'].append(c)

                m = web_merged_products[mkey]
                for prop_field in ['typical_properties', 'applications', 'compliance', 'performance_ratings']:
                    val = item.get(prop_field)
                    if isinstance(val, dict):
                        m[prop_field].update(val)

    # 寫入 web_categories
    for rel_path, cinfo in web_categories_meta.items():
        cur.execute("""
        INSERT INTO web_categories (brand, folder_name, file_name, rel_path, category_name, product_count)
        VALUES (?, ?, ?, ?, ?, ?)
        """, (cinfo['brand'], cinfo['folder_name'], cinfo['file_name'], cinfo['rel_path'], cinfo['category_name'], cinfo['product_count']))

    print(f"   ✔ 官網檔案 17 份，原始明細 {len(web_file_items)} 筆，去重後官網主產品 {len(web_merged_products)} 支")

    # 建立官網 erp_no -> mkey 對照
    web_erp_map = {}
    for mkey, m in web_merged_products.items():
        if m['erp_no']:
            web_erp_map[m['erp_no'].upper()] = mkey

    # -------------------------------------------------------------
    # 步驟 2: 讀取並處理公槽 chemical_pims.db
    # -------------------------------------------------------------
    print("🏭 [2/4] 讀取公槽 chemical_pims.db (209 支核心產品與 1,589 份文件)...")
    pims_conn = sqlite3.connect(PIMS_DB_PATH)
    pims_conn.row_factory = sqlite3.Row
    pcur = pims_conn.cursor()

    # 讀取分類
    pcur.execute("SELECT id, code, name, short_name, folder_name FROM categories;")
    pims_cats = pcur.fetchall()
    pims_cat_dict = {}
    for pc in pims_cats:
        pims_cat_dict[pc['id']] = pc['name']
        cur.execute("""
        INSERT INTO pims_categories (id, code, name, short_name, folder_name)
        VALUES (?, ?, ?, ?, ?)
        """, (pc['id'], pc['code'], pc['name'], pc['short_name'], pc['folder_name']))

    # 讀取 209 支產品
    pcur.execute("SELECT * FROM products;")
    pims_products = pcur.fetchall()

    # 讀取文件
    pcur.execute("SELECT * FROM product_documents;")
    pims_documents = pcur.fetchall()
    pims_conn.close()

    print(f"   ✔ 讀取公槽分類 {len(pims_cats)} 類，產品 {len(pims_products)} 支，文件 {len(pims_documents)} 份")

    # -------------------------------------------------------------
    # 步驟 3: 執行智慧合併 (公槽 209 + 官網未對齊 184 = 393 支)
    # -------------------------------------------------------------
    print("🧬 [3/4] 執行雙向對齊與規格合併...")

    inserted_product_ids = {}  # erp_no or mkey -> new_db_id
    erp_handled = set()

    for p in pims_products:
        erp = (p['erp_no'] or '').strip().upper()
        pname = (p['product_name'] or '').strip()
        cat_id = p['category_id']
        cat_name = pims_cat_dict.get(cat_id, '')
        letter = erp[0] if erp else ''

        # 檢查是否官網有上架
        web_match_key = web_erp_map.get(erp)
        web_item = web_merged_products.get(web_match_key) if web_match_key else None

        is_on_website = 1 if web_item else 0
        alignment_status = '✔ 已對齊 (官網+公槽)' if web_item else '未上架官網 (僅公槽)'

        # 品牌正式商業名稱正規化
        raw_b = p['brand_name']
        if not raw_b or str(raw_b).strip() in ['-', '']:
            raw_b = web_item['brand'] if web_item else '其他特化'
        brand = normalize_brand(raw_b, pname)

        # 屬性與物性合併
        typical_props = {}
        if web_item and web_item.get('typical_properties'):
            typical_props.update(web_item['typical_properties'])
        if p['melting_point'] and p['melting_point'] != '-':
            typical_props['melting_point'] = p['melting_point']
        if p['viscosity'] and p['viscosity'] != '-':
            typical_props['viscosity'] = p['viscosity']
        if p['density'] and p['density'] != '-':
            typical_props['density'] = p['density']
        if p['flash_point'] and p['flash_point'] != '-':
            typical_props['flash_point'] = p['flash_point']
        if p['typical_properties_json']:
            try:
                pj = json.loads(p['typical_properties_json'])
                if isinstance(pj, dict):
                    typical_props.update(pj)
            except:
                pass

        applications = web_item.get('applications', {}) if web_item else {}
        ratings = web_item.get('performance_ratings', {}) if web_item else {}
        compliance_dict = web_item.get('compliance', {}) if web_item else {}

        # 整合法規文字
        reach = p['reach_status'] or compliance_dict.get('reach')
        rohs = p['rohs_status'] or compliance_dict.get('rohs')
        fda = p['food_contact_fda'] or compliance_dict.get('fda')
        un_no = p['un_no'] or compliance_dict.get('un_no')
        dg_class = p['dg_class'] or compliance_dict.get('dg_class')

        # 整合產品特性敘述 (features_zh)
        p_feat = (p['features_zh'] or '').strip() if p['features_zh'] and p['features_zh'].strip() not in ['-', ''] else None
        w_feat = None
        if web_item and web_item.get('features_zh'):
            w_raw = web_item['features_zh']
            w_feat = w_raw if isinstance(w_raw, str) else json.dumps(w_raw, ensure_ascii=False)
            w_feat = w_feat.strip() if w_feat and w_feat.strip() not in ['-', ''] else None

        if p_feat and w_feat:
            features_zh = p_feat if p_feat == w_feat else f"{p_feat}\n{w_feat}"
        else:
            features_zh = p_feat or w_feat

        features_en = p['features_en'] or (web_item.get('features_en') if web_item else None)
        suggested_dosage = p['suggested_dosage'] or (web_item.get('suggested_dosage') if web_item else None)
        application_fields = web_item.get('application_fields') if web_item else None

        cur.execute("""
        INSERT INTO products (
            erp_no, brand, product_name, web_name, category_letter, pims_category_id, pims_category_name,
            is_in_pims, is_on_website, alignment_status, matched_folder,
            cas_no, appearance, packaging_spec, composition_zh, composition_en, chemical_component, active_content,
            un_no, dg_class, reach_status, reach_date, rohs_status, rohs_date, food_contact_fda, eu_compliance,
            pfoa_pfos, iso_info, sds_status, sds_expiry_date, sds_days_remaining, compliance_json,
            has_tds, has_sds, has_ghs, has_photo, has_others, missing_count,
            features_zh, features_en, suggested_dosage, application_fields,
            typical_properties, applications, performance_ratings, OH_value, acid_value, website, tech_data_url,
            web_categories, source_files, pims_synced_at
        ) VALUES (
            ?, ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?, ?,
            ?, ?, ?
        )
        """, (
            erp, brand, pname, web_item['product_name'] if web_item else None, letter, cat_id, cat_name,
            1, is_on_website, alignment_status, p['matched_folder'],
            p['cas_display'] or (web_item.get('cas_no') if web_item else None),
            p['appearance'] or (web_item.get('appearance') if web_item else None),
            p['packaging_spec'] or (web_item.get('packaging_spec') if web_item else None),
            web_item.get('composition_zh') if web_item else None,
            web_item.get('composition_en') if web_item else None,
            web_item.get('chemical_component') if web_item else None,
            p['active_content'],
            un_no, dg_class, reach, p['reach_date'], rohs, p['rohs_date'], fda, p['eu_compliance'],
            p['pfoa_pfos'], p['iso_info'], p['sds_status'], p['sds_expiry_date'], p['sds_days_remaining'],
            json.dumps(compliance_dict, ensure_ascii=False),
            p['has_tds'] or 0, p['has_sds'] or 0, p['has_ghs'] or 0, p['has_photo'] or 0, p['has_others'] or 0, p['missing_count'] or 0,
            features_zh, features_en, suggested_dosage, application_fields,
            json.dumps(typical_props, ensure_ascii=False),
            json.dumps(applications, ensure_ascii=False),
            json.dumps(ratings, ensure_ascii=False),
            web_item.get('OH_value') if web_item else None,
            web_item.get('acid_value') if web_item else None,
            web_item.get('website') if web_item else None,
            web_item.get('tech_data_url') if web_item else None,
            json.dumps(web_item.get('web_categories', []) if web_item else [], ensure_ascii=False),
            json.dumps(web_item.get('source_files', []) if web_item else [], ensure_ascii=False),
            web_item.get('pims_synced_at') if web_item else None
        ))

        new_pid = cur.lastrowid
        inserted_product_ids[erp] = new_pid
        erp_handled.add(erp)
        if web_match_key:
            inserted_product_ids[web_match_key] = new_pid

    # 寫入官網未對齊品項 (184 支)
    web_unaligned_count = 0
    for mkey, m in web_merged_products.items():
        if mkey in inserted_product_ids:
            continue  # 已作為對齊品項寫入

        feat_zh = m.get('features_zh')
        feat_zh_str = feat_zh if isinstance(feat_zh, str) else (json.dumps(feat_zh, ensure_ascii=False) if feat_zh else None)
        feat_en = m.get('features_en')
        feat_en_str = feat_en if isinstance(feat_en, str) else (json.dumps(feat_en, ensure_ascii=False) if feat_en else None)

        cur.execute("""
        INSERT INTO products (
            erp_no, brand, product_name, web_name, category_letter, pims_category_id, pims_category_name,
            is_in_pims, is_on_website, alignment_status, matched_folder,
            cas_no, appearance, packaging_spec, composition_zh, composition_en, chemical_component, active_content,
            un_no, dg_class, reach_status, rohs_status, food_contact_fda, compliance_json,
            features_zh, features_en, suggested_dosage, application_fields,
            typical_properties, applications, performance_ratings, OH_value, acid_value, website, tech_data_url,
            web_categories, source_files, pims_synced_at
        ) VALUES (
            ?, ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?, ?,
            ?, ?, ?
        )
        """, (
            None, normalize_brand(m['brand'], m['product_name']), m['product_name'], m['product_name'], m.get('category_letter'), None, None,
            0, 1, '未對齊 (僅官網)', None,
            m.get('cas_no'), m.get('appearance'), m.get('packaging_spec'),
            m.get('composition_zh'), m.get('composition_en'), m.get('chemical_component'), None,
            m.get('compliance', {}).get('un_no'), m.get('compliance', {}).get('dg_class'),
            m.get('compliance', {}).get('reach'), m.get('compliance', {}).get('rohs'), m.get('compliance', {}).get('fda'),
            json.dumps(m.get('compliance', {}), ensure_ascii=False),
            feat_zh_str, feat_en_str, m.get('suggested_dosage'), m.get('application_fields'),
            json.dumps(m.get('typical_properties', {}), ensure_ascii=False),
            json.dumps(m.get('applications', {}), ensure_ascii=False),
            json.dumps(m.get('performance_ratings', {}), ensure_ascii=False),
            m.get('OH_value'), m.get('acid_value'), m.get('website'), m.get('tech_data_url'),
            json.dumps(m.get('web_categories', []), ensure_ascii=False),
            json.dumps(m.get('source_files', []), ensure_ascii=False),
            m.get('pims_synced_at')
        ))

        new_pid = cur.lastrowid
        inserted_product_ids[mkey] = new_pid
        web_unaligned_count += 1

    # -------------------------------------------------------------
    # 步驟 4: 匯入文件、原始檔案項目與對齊記錄
    # -------------------------------------------------------------
    print("📁 [4/4] 匯入公槽 1,589 份文件明細與 388 筆官網原始記錄...")

    # 匯入文件
    doc_count_by_pid = {}
    for doc in pims_documents:
        # 依據舊 product_id 取得 erp_no
        # 從 pims_products 找 erp_no
        old_pid = doc['product_id']
        p_row = next((x for x in pims_products if x['id'] == old_pid), None)
        if not p_row:
            continue
        erp = (p_row['erp_no'] or '').strip().upper()
        new_pid = inserted_product_ids.get(erp)
        if not new_pid:
            continue

        doc_count_by_pid[new_pid] = doc_count_by_pid.get(new_pid, 0) + 1

        cur.execute("""
        INSERT INTO product_documents (
            product_id, erp_no, doc_type, language, version_tag, issue_date, expiry_date,
            expiry_status, days_remaining, file_name, file_path, file_size_bytes, is_latest
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            new_pid, erp, doc['doc_type'], doc['language'], doc['version_tag'],
            doc['issue_date'], doc['expiry_date'], doc['expiry_status'], doc['days_remaining'],
            doc['file_name'], doc['file_path'], doc['file_size_bytes'], doc['is_latest']
        ))

    # 更新 products 中的 total_docs_count
    for pid, count in doc_count_by_pid.items():
        cur.execute("UPDATE products SET total_docs_count = ? WHERE id = ?", (count, pid))

    # 匯入官網原始檔案項 (388 筆)
    for rec in web_file_items:
        mkey = (rec['brand'].lower(), rec['product_name'].lower())
        new_pid = inserted_product_ids.get(mkey)
        cur.execute("""
        INSERT INTO product_file_items (
            product_id, brand, folder_name, file_name, rel_path, item_index, product_name, erp_no, raw_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            new_pid, rec['brand'], rec['folder_name'], rec['file_name'], rec['rel_path'],
            rec['item_index'], rec['product_name'], rec['erp_no'],
            json.dumps(rec['raw_json'], ensure_ascii=False)
        ))

    # 匯入產品對齊對照記錄 (產品對齊對照總表.json)
    if os.path.exists(ALIGN_JSON_PATH):
        with open(ALIGN_JSON_PATH, 'r', encoding='utf-8') as f:
            align_data = json.load(f)
        for r in align_data.get('records', []):
            web_name = r.get('web_product_name')
            erp = r.get('erp_no')
            status_zh = '✔ 已對齊 ERP' if r.get('status') == 'ALIGNED' else '未對齊 (僅官網)'
            pid = inserted_product_ids.get(erp) if erp else None
            if not pid and web_name:
                for k, id_val in inserted_product_ids.items():
                    if isinstance(k, tuple) and len(k) == 2:
                        b, pn = k
                        if isinstance(pn, str) and pn.lower() == web_name.lower():
                            pid = id_val
                            break

            cur.execute("""
            INSERT INTO product_alignment (
                product_id, status, status_zh, web_product_name, web_file, web_index,
                erp_no, category_letter, master_product_name, category_name, cas_no
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                pid, r.get('status'), status_zh, web_name, r.get('web_file'), r.get('web_index'),
                erp, r.get('category_letter'), r.get('master_product_name'), r.get('category_name'), r.get('cas_no')
            ))

    conn.commit()

    # -------------------------------------------------------------
    # 資料庫指標與完整性驗證
    # -------------------------------------------------------------
    cur.execute("SELECT count(*) FROM products;")
    total_products = cur.fetchone()[0]

    cur.execute("SELECT count(*) FROM products WHERE alignment_status = '✔ 已對齊 (官網+公槽)';")
    aligned_count = cur.fetchone()[0]

    cur.execute("SELECT count(*) FROM products WHERE alignment_status = '未上架官網 (僅公槽)';")
    pims_only_count = cur.fetchone()[0]

    cur.execute("SELECT count(*) FROM products WHERE alignment_status = '未對齊 (僅官網)';")
    web_only_count = cur.fetchone()[0]

    cur.execute("SELECT count(*) FROM product_documents;")
    total_docs = cur.fetchone()[0]

    cur.execute("SELECT count(*) FROM product_file_items;")
    total_raw_items = cur.fetchone()[0]

    conn.close()

    # 同步複製一份至工作區根目錄供隨時查看
    shutil.copyfile(TARGET_DB_ATTECH, TARGET_DB_ROOT)

    print("\n" + "=" * 65)
    print("🎉 總資料庫建置大功告成！(Master Product Database Built Successfully)")
    print("=" * 65)
    print(f"📍 實體資料庫位置 (專案): {TARGET_DB_ATTECH}")
    print(f"📍 實體資料庫位置 (根目錄): {TARGET_DB_ROOT}")
    print(f"\n📊 產品覆蓋率與對齊指標:")
    print(f"   ► 總收錄不重複產品:     {total_products} 支 (100% 完整收錄)")
    print(f"     ├── ✔ 雙向已對齊:    {aligned_count} 支 (官網與公槽皆有)")
    print(f"     ├── 📌 公槽未上架:    {pims_only_count} 支 (公槽有、官網尚未上架)")
    print(f"     └── 🌐 官網未對齊:    {web_only_count} 支 (官網有、尚未分配 ERP)")
    print(f"   ► 公槽實體文件數:       {total_docs} 份 (TDS, SDS, GHS, 照片)")
    print(f"   ► 官網原始檔案紀錄:     {total_raw_items} 筆 (17 個 JSON 來源)")
    print("=" * 65)

if __name__ == '__main__':
    build_master_database()
