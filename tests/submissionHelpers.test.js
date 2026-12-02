const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  formatList,
  createStyledPDF,
  cleanupOldSubmissions,
  recentSubmissions
} = require('../lib/submissionHelpers');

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
});
