const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { syncShellPages } = require('../scripts/sync-shell-pages');

const ROOT = path.resolve(__dirname, '..');

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function isLocalAssetRef(ref) {
  if (!ref || typeof ref !== 'string') return false;
  const trimmed = ref.trim();
  if (!trimmed) return false;
  if (/^(https?:|\/\/|data:|mailto:|tel:|#|javascript:)/i.test(trimmed)) return false;
  if (trimmed.includes('${') || trimmed.includes('{{')) return false;
  return true;
}

describe('ATTech 官網靜態頁面與資產完整性測試', () => {
  const corePages = [
    'index.html',
    'about/index.html',
    'contact/index.html',
    'partners/index.html',
    '404.html',
    'tds/index.html'
  ];

  it('核心靜態頁面皆存在且包含基本 HTML 結構', () => {
    for (const rel of corePages) {
      const abs = path.join(ROOT, rel);
      assert.ok(fs.existsSync(abs), `缺少頁面: ${rel}`);
      const html = fs.readFileSync(abs, 'utf8');
      assert.ok(html.length > 200, `頁面內容過短: ${rel}`);
      assert.match(html, /<!doctype html>|<html/i, `缺少 HTML 根標籤: ${rel}`);
    }
  });

  it('核心頁面引用的本地 script 與 stylesheet 檔案皆存在於磁碟', () => {
    const attrRegex = /<(?:script|link)\b[^>]*(?:src|href)=["']([^"']+)["'][^>]*>/gi;
    for (const rel of ['index.html', 'about/index.html', 'contact/index.html', 'partners/index.html']) {
      const html = readText(rel);
      const pageDir = path.dirname(path.join(ROOT, rel));
      let match;
      while ((match = attrRegex.exec(html)) !== null) {
        const ref = match[1];
        if (!isLocalAssetRef(ref)) continue;
        // Skip root-relative web routes like /about/ or /partners/
        const cleanRef = ref.split('?')[0].split('#')[0];
        if (!/\.(js|css|json|png|jpg|jpeg|webp|svg|ico|woff2?)$/i.test(cleanRef)) continue;
        const resolvedFromBase = cleanRef.startsWith('/')
          ? path.join(ROOT, cleanRef.slice(1))
          : path.resolve(ROOT, cleanRef);
        const resolvedFromPage = path.resolve(pageDir, cleanRef);
        const exists = fs.existsSync(resolvedFromBase) || fs.existsSync(resolvedFromPage);
        assert.ok(exists, `${rel} 引用了不存在的本地資源: ${ref} (${resolvedFromBase})`);
      }
    }
  });

  it('config.json 與 tech_database.json 格式正確且參照的產品 JSON 皆存在', () => {
    const cfg = JSON.parse(readText('config.json'));
    assert.ok(cfg && typeof cfg === 'object', 'config.json 應為物件');
    for (const [brand, brandObj] of Object.entries(cfg)) {
      if (brandObj?.masterPath) {
        const abs = path.resolve(ROOT, brandObj.masterPath.replace(/^\.?\//, ''));
        assert.ok(fs.existsSync(abs), `config.json [${brand}] masterPath 不存在: ${brandObj.masterPath}`);
      }
      for (const f of (brandObj?.files || [])) {
        if (f?.jsonPath) {
          const abs = path.resolve(ROOT, f.jsonPath.replace(/^\.?\//, ''));
          assert.ok(fs.existsSync(abs), `config.json [${brand}/${f.key}] jsonPath 不存在: ${f.jsonPath}`);
        }
      }
    }

    const techDb = JSON.parse(readText('json/tech_database.json'));
    assert.ok(techDb && typeof techDb === 'object', 'json/tech_database.json 應為物件');
  });

  it('SEO 基礎檔案 sitemap.xml 與 robots.txt 存在', () => {
    assert.ok(fs.existsSync(path.join(ROOT, 'sitemap.xml')), '缺少 sitemap.xml');
    assert.ok(fs.existsSync(path.join(ROOT, 'robots.txt')), '缺少 robots.txt');
  });

  it('about/contact/partners 殼層頁面應與 index.html 保持單一來源同步', () => {
    const outOfSync = syncShellPages({ checkOnly: true });
    assert.deepEqual(outOfSync, [], `以下頁面與 index.html 不同步，請執行 npm run sync:shell: ${outOfSync.join(', ')}`);
  });
});
