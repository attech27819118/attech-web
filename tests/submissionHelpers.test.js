const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  formatList,
  createStyledPDF,
  cleanupOldSubmissions,
  recentSubmissions,
  extractClientIpFromEvent,
  extractClientIpFromReq,
  isPrivateOrLoopbackIp,
  lookupIpOrg,
  formatAttributionSummary,
  renderAttributionEmailHtml
} = require('../lib/submissionHelpers');
const attribution = require('../js/attribution');

describe('ATTech 官網表單共用模組 (submissionHelpers) 測試', () => {
  it('formatList 應正確格式化陣列與空值', () => {
    assert.equal(formatList(['塗料', '油墨']), '塗料、油墨');
    assert.equal(formatList([]), '無');
    assert.equal(formatList(''), '無');
    assert.equal(formatList('單一項目'), '單一項目');
  });

  it('createStyledPDF 應產生有效的單頁 PDF Buffer', async () => {
    const buf = await createStyledPDF(
      '樣品申請測試單',
      [{ title: '基本資料', rows: [{ label: '公司名稱', value: '宏威測試股份有限公司' }] }],
      '宏威測試'
    );
    assert.ok(Buffer.isBuffer(buf));
    assert.ok(buf.length > 1000, 'PDF Buffer 應有正常大小');
    assert.equal(buf.subarray(0, 5).toString('ascii'), '%PDF-');
  });

  it('cleanupOldSubmissions 應清除過期提交紀錄並保留近期紀錄', () => {
    recentSubmissions.clear();
    const now = Date.now();
    recentSubmissions.set('expired', now - 5 * 60 * 1000);
    recentSubmissions.set('fresh', now);
    cleanupOldSubmissions();
    assert.equal(recentSubmissions.has('expired'), false);
    assert.equal(recentSubmissions.has('fresh'), true);
    recentSubmissions.clear();
  });

  it('extractClientIpFromEvent 與 extractClientIpFromReq 應正確解析 IPv4 / x-forwarded-for', () => {
    assert.equal(
      extractClientIpFromEvent({ requestContext: { http: { sourceIp: '203.0.113.5' } } }),
      '203.0.113.5'
    );
    assert.equal(
      extractClientIpFromEvent({ headers: { 'X-Forwarded-For': '198.51.100.2, 10.0.0.1' } }),
      '198.51.100.2'
    );
    assert.equal(
      extractClientIpFromReq({ headers: {}, socket: { remoteAddress: '::ffff:192.0.2.9' } }),
      '192.0.2.9'
    );
  });

  it('attribution 模組應產生穩定 visitorId、記錄來源並產出軌跡摘要', () => {
    const createMemoryStorage = () => {
      const map = new Map();
      return {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => map.set(k, String(v))
      };
    };
    const ls = createMemoryStorage();
    const ss = createMemoryStorage();
    const opts = {
      localStorage: ls,
      sessionStorage: ss,
      href: 'https://www.attech.com.tw/?utm_source=google&utm_medium=cpc#products',
      referrer: 'https://www.google.com/search?q=attech',
      hostname: 'www.attech.com.tw'
    };

    const { visitorId, meta } = attribution.initSession(opts);
    assert.ok(visitorId && visitorId.length >= 8);
    assert.equal(meta.visitCount, 1);

    attribution.trackEvent('search', '導熱', opts);
    attribution.trackEvent('view_item', 'TP-300', opts);
    attribution.trackEvent('view_item', 'TP-300', opts); // 30s 內去重
    attribution.trackEvent('download_tds', 'TP-300', opts);

    const payload = attribution.getAttributionPayload(opts);
    assert.equal(payload.visitorId, visitorId);
    assert.equal(payload.journey.length, 3);
    assert.equal(payload.firstTouch.source, 'google');

    const summary = formatAttributionSummary(payload, '203.0.113.5');
    assert.ok(summary.includes(visitorId.slice(0, 8)));
    assert.ok(summary.includes('IP:203.0.113.5'));
    assert.ok(summary.includes('搜尋「導熱」'));
    assert.ok(summary.includes('下載TDS TP-300'));

    const html = renderAttributionEmailHtml(payload, '203.0.113.5');
    assert.ok(html.includes('內部參考'));
  });

  it('lookupIpOrg 應略過私網 IP 並正確解析外部組織資訊', async () => {
    assert.equal(isPrivateOrLoopbackIp('127.0.0.1'), true);
    assert.equal(isPrivateOrLoopbackIp('192.168.1.50'), true);
    assert.equal(isPrivateOrLoopbackIp('211.75.1.1'), false);
    assert.equal(await lookupIpOrg('127.0.0.1'), null);

    const fakeFetch = async () => ({
      ok: true,
      json: async () => ({
        org: 'AS3462 Data Communication Business Group',
        city: 'Taichung',
        country: 'TW'
      })
    });
    const info = await lookupIpOrg('211.75.1.1', { fetchImpl: fakeFetch });
    assert.equal(info.org, 'Data Communication Business Group');
    assert.equal(info.location, 'Taichung, TW');

    const summary = formatAttributionSummary({ visitorId: 'abcd1234-0000' }, '211.75.1.1', info);
    assert.ok(summary.includes('IP:211.75.1.1 (Data Communication Business Group / Taichung, TW)'));
  });
});
