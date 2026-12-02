const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SOURCE_HTML = path.join(ROOT, 'index.html');

const ROUTES = [
  {
    dir: 'about',
    activeTab: 'about',
    url: 'https://www.attech.com.tw/about/',
    title: '宏威應用材料 Discover The Link To Life | 專業特用化學品供應商',
    description: '宏威應用材料 Discover The Link To Life - 專業特用化學品供應商，提供PTFE取代方案、Micro Powders微粉蠟、Dorf Ketal鈦鋯酸酯、Orion特級碳黑等高性能材料與免費索樣服務。'
  },
  {
    dir: 'contact',
    activeTab: 'contact',
    url: 'https://www.attech.com.tw/contact/',
    title: '樣品索取與技術諮詢 | 宏威應用材料 Discover The Link To Life',
    description: '線上索取特用化學品樣品與配方技術諮詢，提供快速詢價與詳細應用需求評估雙模式表單，自動產製正式 PDF 需求單。'
  },
  {
    dir: 'partners',
    activeTab: 'partners',
    url: 'https://www.attech.com.tw/partners/',
    title: '合作夥伴品牌 | 宏威應用材料 Discover The Link To Life',
    description: '宏威應用材料代理銷售 Micro Powders、Dorf Ketal、Orion 等國際領導化學品牌，提供正品保證與原廠技術支援。'
  }
];

function renderShellPage(baseHtml, route) {
  let html = baseHtml;

  html = html.replace(
    /<title id="web-title">[\s\S]*?<\/title>/,
    `<title id="web-title">${route.title}</title>`
  );
  html = html.replace(
    /<meta name="description"\s+content="[^"]*">/,
    `<meta name="description" content="${route.description}">`
  );
  html = html.replace(
    /<link rel="canonical" href="[^"]*">/,
    `<link rel="canonical" href="${route.url}">`
  );
  html = html.replace(
    /<meta property="og:url" content="[^"]*">/,
    `<meta property="og:url" content="${route.url}">`
  );
  html = html.replace(
    /<meta property="og:title" content="[^"]*">/,
    `<meta property="og:title" content="${route.title}">`
  );
  html = html.replace(
    /<meta property="og:description" content="[^"]*">/,
    `<meta property="og:description" content="${route.description}">`
  );
  html = html.replace(
    /<meta name="twitter:url" content="[^"]*">/,
    `<meta name="twitter:url" content="${route.url}">`
  );
  html = html.replace(
    /<meta name="twitter:title" content="[^"]*">/,
    `<meta name="twitter:title" content="${route.title}">`
  );
  html = html.replace(
    /<meta name="twitter:description" content="[^"]*">/,
    `<meta name="twitter:description" content="${route.description}">`
  );

  for (const tab of ['about', 'partners', 'contact']) {
    const isActive = tab === route.activeTab ? 'true' : 'false';
    html = html.replace(
      new RegExp(`(<a\\s+[^>]*id="(?:mobile-)?nav-${tab}"[^>]*aria-selected=")(?:true|false)(")`, 'g'),
      `$1${isActive}$2`
    );
    const tabClass = tab === route.activeTab ? 'tab-content active' : 'tab-content';
    html = html.replace(
      new RegExp(`(<section\\s+id="tab-${tab}"\\s+class=")tab-content(?: active)?(")`),
      `$1${tabClass}$2`
    );
  }

  return html;
}

function syncShellPages({ checkOnly = false } = {}) {
  const baseHtml = fs.readFileSync(SOURCE_HTML, 'utf8');
  const outOfSync = [];

  for (const route of ROUTES) {
    const targetPath = path.join(ROOT, route.dir, 'index.html');
    const expected = renderShellPage(baseHtml, route);
    const current = fs.existsSync(targetPath) ? fs.readFileSync(targetPath, 'utf8') : '';

    if (current !== expected) {
      if (checkOnly) {
        outOfSync.push(`${route.dir}/index.html`);
      } else {
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, expected, 'utf8');
      }
    }
  }

  return outOfSync;
}

if (require.main === module) {
  const checkOnly = process.argv.includes('--check');
  const outOfSync = syncShellPages({ checkOnly });
  if (checkOnly) {
    if (outOfSync.length > 0) {
      console.error('Out-of-sync shell pages:', outOfSync.join(', '));
      process.exit(1);
    }
    console.log('All shell pages (about, contact, partners) are in sync with index.html');
  } else {
    console.log('Synced about/index.html, contact/index.html, partners/index.html from index.html');
  }
}

module.exports = { ROUTES, renderShellPage, syncShellPages };
