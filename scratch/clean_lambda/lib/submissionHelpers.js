const PDFDocument = require('pdfkit');
const path = require('path');
const fs = require('fs');

const GOOGLE_SHEET_VIEW_URL = process.env.GOOGLE_SHEET_VIEW_URL || 'https://docs.google.com/spreadsheets/d/1rsS0tsO1kX9G0HPSBerrI9Jo8SerZRAzjTrMMPNYays/edit?gid=317142515#gid=317142515';
const SUBMISSION_COOLDOWN_MS = 60 * 1000;
const recentSubmissions = new Map();

function formatList(val) {
    if (Array.isArray(val)) {
        return val.length > 0 ? val.join('、') : '無';
    }
    return val || '無';
}

function createStyledPDF(title, sections, companyName) {
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({
            size: 'A4',
            margins: { top: 20, bottom: 15, left: 28, right: 28 },
            bufferPages: true
        });

        const buffers = [];
        doc.on('data', buffers.push.bind(buffers));
        doc.on('end', () => resolve(Buffer.concat(buffers)));
        doc.on('error', reject);

        const fontsDir = path.resolve(__dirname, '..', 'fonts');
        const regularFontPath = path.join(fontsDir, 'NotoSansTC-Regular.ttf');
        const boldFontPath = path.join(fontsDir, 'NotoSansTC-Bold.ttf');

        let fontRegular = 'Helvetica';
        let fontBold = 'Helvetica-Bold';

        if (fs.existsSync(regularFontPath)) {
            doc.registerFont('ChineseRegular', regularFontPath);
            fontRegular = 'ChineseRegular';
        }
        if (fs.existsSync(boldFontPath)) {
            doc.registerFont('ChineseBold', boldFontPath);
            fontBold = 'ChineseBold';
        } else if (fontRegular === 'ChineseRegular') {
            fontBold = 'ChineseRegular';
        }

        const pageWidth = doc.page.width - 56;
        const startX = 28;

        doc.font(fontBold).fontSize(14).fillColor('#0F2C59').text('宏威應用材料 ATTech Materials', startX, 22, { align: 'left' });
        doc.font(fontRegular).fontSize(8).fillColor('#475569').text('Discover The Link To Life | 40661 台中市北屯區廍子巷116號1樓 | TEL: +886-4-2239-8056', startX, 38, { align: 'left' });
        doc.moveTo(startX, 50).lineTo(startX + pageWidth, 50).strokeColor('#1E3A8A').lineWidth(1.5).stroke();

        doc.y = 56;
        doc.font(fontBold).fontSize(12).fillColor('#1E3A8A').text(title, { align: 'center' });
        doc.moveDown(0.25);

        let totalRows = 0;
        sections.forEach(sec => {
            totalRows += (sec.rows ? sec.rows.length : 0);
        });

        const isCompact = totalRows > 15;
        const baseRowHeight = isCompact ? 23 : 26;
        const fontSize = isCompact ? 9 : 9.5;
        const sectionHeaderHeight = isCompact ? 19 : 21;

        sections.forEach(section => {
            const secHeaderY = doc.y;
            doc.rect(startX, secHeaderY, pageWidth, sectionHeaderHeight).fill('#E2E8F0');
            doc.font(fontBold).fontSize(8.5).fillColor('#0F2C59').text(`  ${section.title}`, startX + 4, secHeaderY + 3.5);
            doc.y = secHeaderY + sectionHeaderHeight;

            section.rows.forEach(row => {
                const currentY = doc.y;
                const labelWidth = isCompact ? 120 : 130;
                const valueWidth = pageWidth - labelWidth;
                const textVal = String(row.value || '無');

                doc.font(fontRegular).fontSize(fontSize);
                const measuredHeight = doc.heightOfString(textVal, { width: valueWidth - 14 });
                const actualRowHeight = Math.max(baseRowHeight, Math.min(46, measuredHeight + 8));

                doc.rect(startX, currentY, labelWidth, actualRowHeight).fillAndStroke('#F8FAFC', '#CBD5E1');
                doc.rect(startX + labelWidth, currentY, valueWidth, actualRowHeight).fillAndStroke('#FFFFFF', '#CBD5E1');

                doc.font(fontBold).fontSize(fontSize).fillColor('#1E293B').text(row.label, startX + 7, currentY + 5, {
                    width: labelWidth - 12,
                    ellipsis: true
                });

                doc.font(fontRegular).fontSize(fontSize).fillColor('#334155').text(textVal, startX + labelWidth + 7, currentY + 5, {
                    width: valueWidth - 14,
                    height: actualRowHeight - 6,
                    ellipsis: true
                });

                doc.y = currentY + actualRowHeight;
            });

            doc.y += 6;
        });

        const currentDate = new Date().toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' }).replace(/\u202f/g, ' ');
        const footerY = doc.page.height - 28;

        doc.moveTo(startX, footerY - 4).lineTo(startX + pageWidth, footerY - 4).strokeColor('#CBD5E1').lineWidth(0.5).stroke();
        doc.font(fontRegular).fontSize(7.5).fillColor('#64748B').text(`列印時間：${currentDate} | 宏威應用材料 Discover The Link To Life`, startX, footerY, { width: pageWidth, align: 'left', lineBreak: false });
        doc.font(fontRegular).fontSize(7.5).fillColor('#64748B').text(`第 1 頁 / 共 1 頁`, startX, footerY, { width: pageWidth, align: 'right', lineBreak: false });

        doc.end();
    });
}

function cleanupOldSubmissions() {
    const now = Date.now();
    for (const [key, timestamp] of recentSubmissions.entries()) {
        if (now - timestamp > SUBMISSION_COOLDOWN_MS * 2) {
            recentSubmissions.delete(key);
        }
    }
}

function normalizeIp(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const first = raw.split(',')[0].trim().replace(/^::ffff:/i, '');
    return first;
}

function getHeaderInsensitive(headers, name) {
    if (!headers || typeof headers !== 'object') return '';
    const target = name.toLowerCase();
    for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === target) {
            const val = headers[key];
            return Array.isArray(val) ? val[0] : (val || '');
        }
    }
    return '';
}

function extractClientIpFromEvent(event) {
    if (!event || typeof event !== 'object') return '';
    const raw =
        event.requestContext?.http?.sourceIp ||
        event.requestContext?.identity?.sourceIp ||
        getHeaderInsensitive(event.headers, 'x-forwarded-for') ||
        '';
    return normalizeIp(raw);
}

function extractClientIpFromReq(req) {
    if (!req || typeof req !== 'object') return '';
    const forwarded = getHeaderInsensitive(req.headers, 'x-forwarded-for');
    const raw = forwarded || req.socket?.remoteAddress || req.ip || '';
    return normalizeIp(raw);
}

function isPrivateOrLoopbackIp(ip) {
    if (!ip || typeof ip !== 'string') return true;
    if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') return true;
    if (/^(10\.|192\.168\.|127\.|169\.254\.)/.test(ip)) return true;
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) return true;
    if (/^(fc|fd|fe80:)/i.test(ip)) return true;
    return false;
}

async function lookupIpOrg(ip, opts = {}) {
    if (isPrivateOrLoopbackIp(ip)) return null;
    const fetchFn = opts.fetchImpl || (typeof fetch === 'function' ? fetch : null);
    if (!fetchFn) return null;

    const timeoutMs = Number(opts.timeoutMs) || 1500;
    const token = opts.token !== undefined ? opts.token : (process.env.IPINFO_TOKEN || '');
    const url = `https://ipinfo.io/${encodeURIComponent(ip)}/json${token ? `?token=${encodeURIComponent(token)}` : ''}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetchFn(url, { signal: controller.signal });
        if (!res || !res.ok) return null;
        const json = await res.json();
        if (!json || typeof json !== 'object') return null;

        const org = typeof json.org === 'string' ? json.org.replace(/^AS\d+\s+/i, '').trim() : '';
        const location = [json.city, json.region, json.country].filter(Boolean).join(', ');
        if (!org && !location) return null;
        return { org, location, rawOrg: json.org || '' };
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

function formatTouchLabel(touch) {
    if (!touch || typeof touch !== 'object') return '';
    const src = touch.source || 'direct';
    const parts = [src];
    if (touch.medium && touch.medium !== 'none' && touch.medium !== 'referral') {
        parts.push(touch.medium);
    }
    if (touch.campaign) {
        parts.push(`campaign:${touch.campaign}`);
    }
    return parts.join(' / ');
}

function formatJourneyStep(step) {
    if (!step || typeof step !== 'object' || !step.label) return '';
    const label = String(step.label).trim();
    switch (step.type) {
        case 'search': return `搜尋「${label}」`;
        case 'view_item': return `看產品 ${label}`;
        case 'view_tds': return `預覽TDS ${label}`;
        case 'download_tds': return `下載TDS ${label}`;
        case 'add_to_compare': return `比較 ${label}`;
        default: return `${step.type || '動作'}:${label}`;
    }
}

function formatDateTaipei(ts) {
    if (!ts) return '';
    try {
        return new Date(ts).toLocaleDateString('zh-TW', {
            timeZone: 'Asia/Taipei',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        });
    } catch {
        return '';
    }
}

function formatAttributionSummary(attribution, clientIp, ipInfo) {
    const parts = [];
    const attr = attribution && typeof attribution === 'object' ? attribution : null;

    if (attr?.visitorId) {
        parts.push(`訪客ID:${String(attr.visitorId).slice(0, 8)}`);
    }
    if (clientIp) {
        const orgTag = ipInfo?.org ? ` (${ipInfo.org}${ipInfo.location ? ` / ${ipInfo.location}` : ''})` : '';
        parts.push(`IP:${clientIp}${orgTag}`);
    }
    if (attr?.visitCount) {
        const firstDate = formatDateTaipei(attr.firstVisitAt);
        parts.push(firstDate ? `來訪:第${attr.visitCount}次(首次${firstDate})` : `來訪:第${attr.visitCount}次`);
    }
    if (attr?.firstTouch) {
        const firstLabel = formatTouchLabel(attr.firstTouch);
        const lastLabel = attr.lastTouch ? formatTouchLabel(attr.lastTouch) : '';
        if (firstLabel && lastLabel && firstLabel !== lastLabel) {
            parts.push(`首次來源:${firstLabel} | 本次:${lastLabel}`);
        } else if (firstLabel) {
            parts.push(`來源:${firstLabel}`);
        }
    }
    if (Array.isArray(attr?.journey) && attr.journey.length > 0) {
        const steps = attr.journey.slice(-10).map(formatJourneyStep).filter(Boolean);
        if (steps.length > 0) {
            parts.push(`足跡:${steps.join(' → ')}`);
        }
    }
    return parts.join(' | ');
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function renderAttributionEmailText(attribution, clientIp, ipInfo) {
    const summary = formatAttributionSummary(attribution, clientIp, ipInfo);
    if (!summary) return '';
    return `\n[內部參考 - 訪客來源與站內足跡]\n${summary}\n`;
}

function renderAttributionEmailHtml(attribution, clientIp, ipInfo) {
    const summary = formatAttributionSummary(attribution, clientIp, ipInfo);
    if (!summary) return '';
    return `
                <div style="margin-top: 14px; padding: 10px 12px; background-color: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 6px; font-size: 12px; color: #475569; line-height: 1.6;">
                    <strong style="color: #0f2c59;">內部參考（訪客來源與站內足跡，未列入客戶 PDF）：</strong><br>
                    ${escapeHtml(summary)}
                </div>`;
}

async function appendToGoogleSheet(data, pdfBuffer, pdfFilename, logPrefix = '[GoogleSheet]') {
    const webhookUrl = process.env.GOOGLE_SHEET_WEBHOOK_URL || 'https://script.google.com/macros/s/AKfycbxvdFXsz57oSrdAVynVet9_v4VPqAp0ZedUsSYVY7awLXYIbl8Dlgn__kgU-qW9p1nHQw/exec';
    if (!webhookUrl) return;

    try {
        const attributionNote = formatAttributionSummary(data.attribution, data.clientIp, data.ipInfo);
        const combinedInternalNote = [data.internalNote, attributionNote].filter(Boolean).join(' | ');
        const payload = {
            applyDate: data.applyDate || new Date().toISOString().split('T')[0].replace(/-/g, '/'),
            company: data.company || '',
            contact: data.contact || '',
            email: data.email || '',
            sampleReq: data.sampleReq || (Array.isArray(data.sampleItems) ? data.sampleItems.map(s => s.name + (s.qty ? ` (${s.qty})` : '')).join('；') : (data.sample || '')),
            remarks: data.remarks || data.message || '',
            sampleSent: '',
            quoted: '',
            owner: '',
            phone: data.phone || data.mobile || '',
            fax: data.fax || '',
            address: data.address || '',
            internalNote: combinedInternalNote,
            pdfBase64: pdfBuffer ? Buffer.from(pdfBuffer).toString('base64') : '',
            pdfFileName: pdfFilename || `${data.company || '客戶'}_樣品申請單.pdf`
        };

        const res = await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const resJson = await res.json().catch(() => ({}));
        console.log(`${logPrefix} Synced row: ${payload.company} (HTTP ${res.status}), pdfUrl: ${resJson.pdfUrl || 'none'}`);
        return resJson;
    } catch (err) {
        console.error(`${logPrefix} Error:`, err.message);
    }
}

module.exports = {
    GOOGLE_SHEET_VIEW_URL,
    SUBMISSION_COOLDOWN_MS,
    recentSubmissions,
    formatList,
    createStyledPDF,
    cleanupOldSubmissions,
    extractClientIpFromEvent,
    extractClientIpFromReq,
    isPrivateOrLoopbackIp,
    lookupIpOrg,
    formatAttributionSummary,
    renderAttributionEmailText,
    renderAttributionEmailHtml,
    appendToGoogleSheet
};
