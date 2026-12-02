const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const JS_DIR = path.resolve(__dirname, '..', 'js');

function createFrontendSandbox() {
  const sandbox = {
    console,
    window: { location: { pathname: '/', search: '', hostname: 'localhost' }, APP_BASE_HREF: '/' },
    document: { querySelector: () => null, getElementById: () => null, querySelectorAll: () => [] },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    navigator: { userAgent: 'node-test' },
    URLSearchParams,
    setTimeout,
    clearTimeout,
    RegExp,
    Math,
    Date,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Map,
    Set
  };
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);

  for (const file of ['state.js', 'search-engine.js', 'filter-engine.js']) {
    const code = fs.readFileSync(path.join(JS_DIR, file), 'utf8');
    vm.runInContext(code, sandbox, { filename: file });
  }
  return sandbox;
}

describe('ATTech 官網前端 JS 語法與核心模組測試', () => {
  it('js/ 目錄下所有前端腳本皆通過 JS 語法解析', () => {
    const files = fs.readdirSync(JS_DIR).filter(f => f.endsWith('.js'));
    assert.ok(files.length >= 8, '應包含核心前端 JS 模組');
    for (const file of files) {
      const code = fs.readFileSync(path.join(JS_DIR, file), 'utf8');
      assert.doesNotThrow(() => new vm.Script(code, { filename: file }), `語法錯誤: js/${file}`);
    }
  });

  it('SearchEngine.parseTokens 應支援空格、全形空格、引號片語與去重', () => {
    const sb = createFrontendSandbox();
    const tokens = vm.runInContext('SearchEngine.parseTokens(\'PE　"high gloss", PE + 消光\')', sb);
    assert.deepEqual(Array.from(tokens), ['PE', 'high gloss', '消光']);
  });

  it('SearchEngine.buildTokenRegex 對短英文關鍵字應有邊界保護避免誤判', () => {
    const sb = createFrontendSandbox();
    const matchedExact = vm.runInContext('SearchEngine.buildTokenRegex("PE").test("PE 蠟粉")', sb);
    const matchedInsideWord = vm.runInContext('SearchEngine.buildTokenRegex("PE").test("temperature resistance")', sb);
    assert.equal(matchedExact, true);
    assert.equal(matchedInsideWord, false);
  });

  it('SearchEngine.scoreProduct 應給予完全符合型號最高權重並執行 AND 邏輯', () => {
    const sb = createFrontendSandbox();
    sb.testProducts = [
      { product_name: 'Acematt OK 412', brand_code: 'Evonik', main_usage: '木器塗料消光粉' },
      { product_name: 'Acematt TS 100', brand_code: 'Evonik', main_usage: '高透明度消光粉' }
    ];
    const exactScore = vm.runInContext('SearchEngine.scoreProduct(testProducts[0], ["Acematt OK 412"], "", "Evonik")', sb);
    const partialScore = vm.runInContext('SearchEngine.scoreProduct(testProducts[0], ["消光粉"], "", "Evonik")', sb);
    const missAndScore = vm.runInContext('SearchEngine.scoreProduct(testProducts[0], ["Evonik", "不存在"], "", "Evonik")', sb);
    assert.ok(exactScore > partialScore, `完全符合分數 (${exactScore}) 應高於用途分數 (${partialScore})`);
    assert.equal(missAndScore, 0);
  });

  it('ProductFilterEngine.filter 與 compareSortValues 應正確篩選與排序', () => {
    const sb = createFrontendSandbox();
    const filtered = vm.runInContext(`
      AppState.productLine = 'coatings';
      const sampleProducts = [
        { product_name: 'MicroPro 400', brand_code: 'MPI', performance_ratings: { scratch_resistance: 4 }, featured_categories: ['耐磨'] },
        { product_name: 'AquaBead 525E', brand_code: 'MPI', performance_ratings: { scratch_resistance: 0 }, featured_categories: ['水性'] }
      ];
      ProductFilterEngine.filter(sampleProducts, { partner: 'MPI', category: '耐磨', searchQuery: '', filters: { scratch_resistance: true } });
    `, sb);
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].product_name, 'MicroPro 400');

    const sortCmp = vm.runInContext('compareSortValues("10", "—", "asc")', sb);
    assert.equal(sortCmp, -1, '有效數值應排在無效佔位符 — 之前');
  });
});
