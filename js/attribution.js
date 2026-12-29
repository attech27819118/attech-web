/**
 * ATTech 第一方訪客識別與站內行為歸因模組 (attribution.js)
 * - 於 localStorage 產生並保存匿名 visitorId (UUID)
 * - 記錄首次進站 (First-touch) 與本次工作階段 (Last-touch) 來源與 UTM
 * - 記錄站內關鍵行為軌跡（搜尋、瀏覽產品、加入比較、預覽/下載 TDS），上限 30 筆
 * - 表單送出時透過 getAttributionPayload() 一併回傳給後端
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        var api = factory();
        root.ATTechAttribution = api;
        if (typeof document !== 'undefined') {
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', function () { api.initSession(); });
            } else {
                api.initSession();
            }
        }
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var KEYS = {
        VISITOR_ID: 'attech_visitor_id',
        VISITOR_META: 'attech_visitor_meta',
        FIRST_TOUCH: 'attech_first_touch',
        LAST_TOUCH: 'attech_last_touch',
        JOURNEY: 'attech_journey',
        SESSION_STARTED: 'attech_session_started'
    };

    var MAX_JOURNEY_ITEMS = 30;
    var DEDUP_WINDOW_MS = 30 * 1000;

    function safeGet(storage, key) {
        try {
            return storage ? storage.getItem(key) : null;
        } catch (e) {
            return null;
        }
    }

    function safeSet(storage, key, value) {
        try {
            if (storage) storage.setItem(key, value);
        } catch (e) {
            // 無痕模式或儲存空間受限時靜默略過
        }
    }

    function safeParse(raw, fallback) {
        if (!raw) return fallback;
        try {
            var parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : fallback;
        } catch (e) {
            return fallback;
        }
    }

    function generateUuid() {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
            return crypto.randomUUID();
        }
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
            var r = Math.random() * 16 | 0;
            var v = c === 'x' ? r : (r & 0x3 | 0x8);
            return v.toString(16);
        });
    }

    function extractHost(urlStr) {
        if (!urlStr || typeof urlStr !== 'string') return '';
        try {
            return new URL(urlStr).hostname.toLowerCase();
        } catch (e) {
            return '';
        }
    }

    function parseTouch(href, referrer, currentHost) {
        var utmSource = '';
        var utmMedium = '';
        var utmCampaign = '';
        var utmTerm = '';
        var landingPage = '';

        try {
            var u = new URL(href);
            landingPage = (u.pathname || '/') + (u.hash || '');
            utmSource = u.searchParams.get('utm_source') || '';
            utmMedium = u.searchParams.get('utm_medium') || '';
            utmCampaign = u.searchParams.get('utm_campaign') || '';
            utmTerm = u.searchParams.get('utm_term') || '';
        } catch (e) {
            landingPage = '/';
        }

        var refHost = extractHost(referrer);
        var hostLower = (currentHost || '').toLowerCase();
        if (refHost && hostLower && refHost === hostLower) {
            refHost = '';
        }

        var source = utmSource || refHost || 'direct';
        return {
            source: source,
            medium: utmMedium || (refHost ? 'referral' : (utmSource ? '' : 'none')),
            campaign: utmCampaign,
            term: utmTerm,
            referrer: refHost,
            landingPage: landingPage.slice(0, 120),
            ts: Date.now()
        };
    }

    function getStorages(opts) {
        var o = opts || {};
        var ls = o.localStorage !== undefined ? o.localStorage : (typeof localStorage !== 'undefined' ? localStorage : null);
        var ss = o.sessionStorage !== undefined ? o.sessionStorage : (typeof sessionStorage !== 'undefined' ? sessionStorage : null);
        return { ls: ls, ss: ss };
    }

    function getVisitorId(opts) {
        var st = getStorages(opts).ls;
        var existing = safeGet(st, KEYS.VISITOR_ID);
        if (existing && typeof existing === 'string' && existing.length >= 8) {
            return existing;
        }
        var created = generateUuid();
        safeSet(st, KEYS.VISITOR_ID, created);
        return created;
    }

    function initSession(opts) {
        var o = opts || {};
        var storages = getStorages(o);
        var ls = storages.ls;
        var ss = storages.ss;

        var visitorId = getVisitorId(o);
        var now = Date.now();

        var meta = safeParse(safeGet(ls, KEYS.VISITOR_META), null);
        if (!meta) {
            meta = { firstVisitAt: now, visitCount: 0, lastVisitAt: now };
        }

        var isNewSession = !safeGet(ss, KEYS.SESSION_STARTED);
        if (isNewSession) {
            meta.visitCount = (Number(meta.visitCount) || 0) + 1;
            meta.lastVisitAt = now;
            safeSet(ls, KEYS.VISITOR_META, JSON.stringify(meta));
            safeSet(ss, KEYS.SESSION_STARTED, String(now));
        }

        var href = o.href !== undefined ? o.href : (typeof window !== 'undefined' && window.location ? window.location.href : '');
        var referrer = o.referrer !== undefined ? o.referrer : (typeof document !== 'undefined' ? document.referrer : '');
        var host = o.hostname !== undefined ? o.hostname : (typeof window !== 'undefined' && window.location ? window.location.hostname : '');

        var currentTouch = parseTouch(href, referrer, host);

        if (!safeGet(ls, KEYS.FIRST_TOUCH)) {
            safeSet(ls, KEYS.FIRST_TOUCH, JSON.stringify(currentTouch));
        }

        // 若為新工作階段，或本次帶有明確外部來源 / UTM，更新 session lastTouch
        var existingLast = safeParse(safeGet(ss, KEYS.LAST_TOUCH), null);
        if (!existingLast || currentTouch.source !== 'direct') {
            safeSet(ss, KEYS.LAST_TOUCH, JSON.stringify(currentTouch));
        }

        // 若已載入 PostHog，將匿名 visitorId 綁定為 distinct_id
        if (typeof window !== 'undefined' && window.posthog && typeof window.posthog.identify === 'function') {
            try {
                window.posthog.identify(visitorId, {
                    first_source: (safeParse(safeGet(ls, KEYS.FIRST_TOUCH), {}) || {}).source || 'direct',
                    visit_count: meta.visitCount
                });
            } catch (e) {}
        }

        // 錯誤追蹤：啟用 PostHog 未捕捉例外自動擷取（window.onerror / unhandledrejection）
        if (typeof window !== 'undefined' && window.posthog && typeof window.posthog.set_config === 'function') {
            try {
                window.posthog.set_config({ capture_exceptions: true });
            } catch (e) {}
        }

        return { visitorId: visitorId, meta: meta };
    }

    function trackEvent(type, label, opts) {
        if (!type || !label) return;
        var ls = getStorages(opts).ls;
        var cleanLabel = String(label).trim().slice(0, 80);
        if (!cleanLabel) return;

        var journey = safeParse(safeGet(ls, KEYS.JOURNEY), []);
        if (!Array.isArray(journey)) journey = [];

        var now = Date.now();
        var last = journey[journey.length - 1];
        if (last && last.type === type && last.label === cleanLabel && (now - (last.t || 0)) < DEDUP_WINDOW_MS) {
            return;
        }

        journey.push({ t: now, type: String(type), label: cleanLabel });
        if (journey.length > MAX_JOURNEY_ITEMS) {
            journey = journey.slice(journey.length - MAX_JOURNEY_ITEMS);
        }
        safeSet(ls, KEYS.JOURNEY, JSON.stringify(journey));

        if (typeof window !== 'undefined' && window.posthog && typeof window.posthog.capture === 'function') {
            try {
                window.posthog.capture(String(type), { label: cleanLabel });
            } catch (e) {}
        }
    }

    function getAttributionPayload(opts) {
        var storages = getStorages(opts);
        var ls = storages.ls;
        var ss = storages.ss;

        var visitorId = getVisitorId(opts);
        var meta = safeParse(safeGet(ls, KEYS.VISITOR_META), { firstVisitAt: Date.now(), visitCount: 1, lastVisitAt: Date.now() });
        var firstTouch = safeParse(safeGet(ls, KEYS.FIRST_TOUCH), null);
        var lastTouch = safeParse(safeGet(ss, KEYS.LAST_TOUCH), null) || firstTouch;
        var journey = safeParse(safeGet(ls, KEYS.JOURNEY), []);

        return {
            visitorId: visitorId,
            visitCount: Number(meta.visitCount) || 1,
            firstVisitAt: meta.firstVisitAt || null,
            firstTouch: firstTouch,
            lastTouch: lastTouch,
            journey: Array.isArray(journey) ? journey : []
        };
    }

    return {
        KEYS: KEYS,
        parseTouch: parseTouch,
        getVisitorId: getVisitorId,
        initSession: initSession,
        trackEvent: trackEvent,
        getAttributionPayload: getAttributionPayload
    };
});
