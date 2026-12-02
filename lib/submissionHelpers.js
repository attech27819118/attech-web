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

async function appendToGoogleSheet(data, pdfBuffer, pdfFilename, logPrefix = '[GoogleSheet]') {
    const webhookUrl = process.env.GOOGLE_SHEET_WEBHOOK_URL || 'https://script.google.com/macros/s/AKfycbxvdFXsz57oSrdAVynVet9_v4VPqAp0ZedUsSYVY7awLXYIbl8Dlgn__kgU-qW9p1nHQw/exec';
    if (!webhookUrl) return;

    try {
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
            internalNote: '',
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
    appendToGoogleSheet
};
