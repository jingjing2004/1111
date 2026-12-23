// ==UserScript==
// @name         FolioTavern 小说阅读器（酒馆助手/浏览器脚本版 v1.9.70）
// @namespace    https://foliotavern.local/
// @version      1.9.70
// @description  酒馆一键切换纸书小说阅读模式：支持悬浮球白天/黑色模式、左右分页/滚动阅读、首行缩进防重叠、长条状态栏可拖拽滑块、自定义壁纸与配色，非阅读模式下零干扰。
// @match        *://*/*
// @grant        none
// ==/UserScript==

(function () {
    'use strict';
    if (window.__folioTavernScriptV1970) return;
    window.__folioTavernScriptV1970 = true;

    const STORAGE_KEY = 'foliotavern_script_settings_v1970';
    const PRESETS = [
        { name: '素宣白', paper: '#f3efe6', ink: '#322d26', quote: '#7c5c3e' },
        { name: '暖杏黄', paper: '#e7dac2', ink: '#3e3326', quote: '#8a5a36' },
        { name: '雾蓝纸', paper: '#d4dae0', ink: '#2d3540', quote: '#4b6584' },
        { name: '竹影绿', paper: '#d6e2d3', ink: '#263529', quote: '#3d6b4c' },
        { name: '焦糖夜', paper: '#1e1c1a', ink: '#d6cfc5', quote: '#c8a682' },
        { name: '深石板', paper: '#1c2026', ink: '#c8d0da', quote: '#8fa8c8' }
    ];

    const DEFAULT_SETTINGS = {
        paperHex: '#f3efe6',
        inkHex: '#322d26',
        quoteHex: '#7c5c3e',
        fontSize: 18,
        lineHeight: 1.85,
        paraGap: 0.9,
        padH: 22,
        firstIndent: true,
        scrollMode: false,
        quoteStyle: 'none', // none | underline | gradient
        statusScale: 100,
        wallpaperDataUrl: '',
        wallpaperEnabled: false,
        wallpaperVeil: 25,
        floatTheme: 'light', // light | dark
        floatDock: true,
        hideFloat: false,
        floatSide: 'right', // left | right
        floatY: 0.56
    };

    function loadSettings() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return Object.assign({}, DEFAULT_SETTINGS);
            const parsed = JSON.parse(raw);
            return Object.assign({}, DEFAULT_SETTINGS, parsed || {});
        } catch (e) {
            return Object.assign({}, DEFAULT_SETTINGS);
        }
    }

    let settings = loadSettings();
    function saveSettings() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
        } catch (e) {}
    }

    const state = {
        enabled: false,
        active: null,
        page: 0,
        turning: false,
        panelOpen: false,
        chatObs: null,
        tuckTimer: null
    };

    function getChat() { return document.getElementById('chat'); }
    function getMessages() {
        const ch = getChat();
        return ch ? Array.from(ch.querySelectorAll(':scope > .mes')) : [];
    }
    function getVp(mes) { return mes ? mes.querySelector('.mes_block') : null; }
    function getText(mes) { return mes ? mes.querySelector('.mes_text') : null; }

    function isDarkHex(hex) {
        const m = String(hex || '').replace('#', '');
        if (m.length !== 6) return false;
        const r = parseInt(m.slice(0, 2), 16) || 0;
        const g = parseInt(m.slice(2, 4), 16) || 0;
        const b = parseInt(m.slice(4, 6), 16) || 0;
        return (0.299 * r + 0.587 * g + 0.114 * b) < 128;
    }

    function hasVisibleCardStyle(el) {
        if (!el || el.nodeType !== 1) return false;
        const cs = window.getComputedStyle(el);
        if (!cs || cs.display === 'none' || cs.visibility === 'hidden') return false;
        const bg = cs.backgroundColor || '';
        const hasBg = bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'rgba(0,0,0,0)';
        const hasBgImg = cs.backgroundImage && cs.backgroundImage !== 'none';
        const hasBorder = (parseFloat(cs.borderTopWidth) || 0) >= 1 || (parseFloat(cs.borderLeftWidth) || 0) >= 1;
        const hasShadow = cs.boxShadow && cs.boxShadow !== 'none';
        const isScrollable = (el.scrollHeight > el.clientHeight + 6 && /(auto|scroll)/.test(cs.overflowY));
        return hasBg || hasBgImg || hasBorder || hasShadow || isScrollable;
    }

    // ============================================================
    // 1. UI & Reading Styles (reading CSS disabled when in Tavern mode!)
    // ============================================================
    const uiStyle = document.createElement('style');
    uiStyle.id = 'ft-script-ui-style';
    uiStyle.textContent = `
        #ft-fab {
            position: fixed;
            z-index: 2147483000;
            width: 44px;
            height: 44px;
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            touch-action: none;
            user-select: none;
            -webkit-user-select: none;
            box-shadow: 0 4px 14px rgba(0,0,0,0.18);
            transition: transform 220ms ease, opacity 220ms ease, background-color 180ms ease, border-color 180ms ease;
            box-sizing: border-box;
        }
        #ft-fab.ft-light {
            background: rgba(250, 247, 242, 0.96);
            border: 1.5px solid rgba(120, 96, 72, 0.34);
            color: #5C4D3F;
        }
        #ft-fab.ft-dark {
            background: rgba(30, 29, 27, 0.92);
            border: 1.5px solid rgba(158, 146, 132, 0.40);
            color: #DDD4C6;
        }
        #ft-fab.ft-tucked-right { transform: translateX(22px); opacity: 0.55; }
        #ft-fab.ft-tucked-left { transform: translateX(-22px); opacity: 0.55; }
        #ft-fab.ft-hidden { display: none !important; }
        #ft-backdrop {
            position: fixed;
            inset: 0;
            z-index: 15;
            display: none;
            pointer-events: none;
            background-position: center;
            background-size: cover;
            background-repeat: no-repeat;
        }
        #ft-backdrop-veil {
            position: absolute;
            inset: 0;
        }
        #ft-panel-mask {
            position: fixed;
            inset: 0;
            z-index: 2147483010;
            background: rgba(0,0,0,0.36);
            display: none;
            align-items: flex-end;
            justify-content: center;
        }
        #ft-panel-mask.open { display: flex; }
        #ft-panel {
            width: 100%;
            max-width: 520px;
            max-height: 82dvh;
            overflow-y: auto;
            border-radius: 20px 20px 0 0;
            padding: 16px 16px calc(18px + env(safe-area-inset-bottom, 0px)) 16px;
            box-sizing: border-box;
            font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
            box-shadow: 0 -8px 30px rgba(0,0,0,0.22);
        }
        #ft-panel.ft-p-light { background: #FAF7F2; color: #2E2924; }
        #ft-panel.ft-p-dark { background: #1E1C1A; color: #E2DBD0; }
        .ft-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            padding: 10px 12px;
            border-radius: 12px;
            margin-bottom: 8px;
            background: rgba(128,128,128,0.09);
            font-size: 13px;
        }
        .ft-seg {
            display: inline-flex;
            gap: 4px;
            padding: 3px;
            border-radius: 10px;
            background: rgba(128,128,128,0.14);
        }
        .ft-seg button {
            border: 0;
            background: transparent;
            color: inherit;
            opacity: 0.72;
            font-size: 12px;
            padding: 5px 10px;
            border-radius: 8px;
            cursor: pointer;
        }
        .ft-seg button.active {
            background: rgba(128,128,128,0.28);
            opacity: 1;
            font-weight: 600;
        }
        .ft-presets {
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: 8px;
            margin-bottom: 10px;
        }
        .ft-preset-btn {
            border: 1px solid rgba(128,128,128,0.28);
            border-radius: 10px;
            padding: 8px 6px;
            font-size: 12px;
            cursor: pointer;
            text-align: center;
        }
        .ft-btn-primary {
            width: 100%;
            border: 0;
            border-radius: 12px;
            padding: 11px;
            font-size: 14px;
            font-weight: 600;
            cursor: pointer;
            margin-bottom: 12px;
            background: #7C5C3E;
            color: #fff;
        }
        .ft-range { width: 150px; accent-color: #7C5C3E; }
    `;
    document.head.appendChild(uiStyle);

    const readStyle = document.createElement('style');
    readStyle.id = 'ft-script-reading-style';
    readStyle.textContent = `
        :root {
            --ft-ink: #322d26;
            --ft-quote: #7c5c3e;
            --ft-font-size: 18px;
            --ft-line-height: 1.85;
            --ft-para-gap: 0.9em;
            --ft-indent: 2em;
            --ft-pad-h: 22px;
            --ft-status-scale: 1;
        }
        html.ft-lock, body.ft-reading {
            margin: 0 !important; padding: 0 !important;
            width: 100% !important; height: 100% !important;
            overflow: hidden !important; background: transparent !important;
        }
        body.ft-reading #bg1, body.ft-reading #bg_custom, body.ft-reading #top-bar,
        body.ft-reading #top-settings-holder, body.ft-reading #form_sheld {
            display: none !important;
        }
        body.ft-reading #sheld {
            position: fixed !important; inset: 0 !important;
            width: 100% !important; max-width: none !important;
            height: 100% !important; max-height: none !important;
            margin: 0 !important; padding: 0 !important; border: 0 !important;
            background: transparent !important; z-index: 20 !important;
        }
        body.ft-reading #chat {
            position: fixed !important; inset: 0 !important;
            display: grid !important;
            grid-template-columns: minmax(0, 1fr) !important;
            grid-template-rows: auto minmax(0, 1fr) auto !important;
            row-gap: 6px !important;
            width: 100% !important; height: 100dvh !important;
            box-sizing: border-box !important; overflow: hidden !important;
            background: transparent !important;
            padding: calc(12px + env(safe-area-inset-top, 0px)) var(--ft-pad-h) calc(12px + env(safe-area-inset-bottom, 0px)) var(--ft-pad-h) !important;
            user-select: none !important; -webkit-user-select: none !important;
        }
        body.ft-reading #chat > :not(.ft-active):not(#ft-header):not(#ft-footer) { display: none !important; }
        #ft-header, #ft-footer { display: none; }
        body.ft-reading #chat > #ft-header {
            grid-row: 1 !important; display: flex !important; align-items: center; justify-content: space-between;
            width: min(100%, 760px); margin: 0 auto; font-size: 13px; color: var(--ft-ink); opacity: 0.65;
        }
        body.ft-reading #chat > #ft-footer {
            grid-row: 3 !important; display: flex !important; align-items: center; justify-content: space-between;
            width: min(100%, 760px); margin: 0 auto; font-size: 12px; color: var(--ft-ink); opacity: 0.62;
            font-variant-numeric: tabular-nums;
        }
        body.ft-reading #chat > .mes.ft-active {
            grid-row: 2 !important; display: block !important; position: relative !important;
            width: min(100%, 760px) !important; height: 100% !important; margin: 0 auto !important;
            padding: 8px 0 !important; border: 0 !important; background: transparent !important;
            box-shadow: none !important; box-sizing: border-box !important;
        }
        body.ft-reading #chat > .mes.ft-active > :not(.mes_block),
        body.ft-reading #chat > .mes.ft-active .mes_block > :not(.mes_text),
        body.ft-reading :is(.mes_reasoning_details, .mes_reasoning_header, .mes_reasoning_content) {
            display: none !important;
        }
        body.ft-reading #chat > .mes.ft-active .mes_block {
            display: block !important; width: var(--ft-vp-w, 100%) !important; height: 100% !important;
            margin: 0 auto !important; padding: 0 !important; overflow: hidden !important;
            background: transparent !important; border: 0 !important; box-shadow: none !important;
        }
        body.ft-reading #chat > .mes.ft-active .mes_block > .mes_text {
            display: block !important; width: var(--ft-col-w, 100%) !important; height: 100% !important;
            margin: 0 !important; padding: 0 !important; background: transparent !important;
            column-count: auto !important; column-width: var(--ft-col-w, 320px) !important;
            column-gap: 40px !important; column-fill: auto !important; overflow: visible !important;
            font-size: var(--ft-font-size) !important; line-height: var(--ft-line-height) !important;
            color: var(--ft-ink) !important; text-align: justify !important; overflow-wrap: anywhere !important;
        }
        body.ft-reading.ft-scroll #chat > .mes.ft-active .mes_block {
            overflow-y: auto !important; overflow-x: hidden !important; -webkit-overflow-scrolling: touch !important;
        }
        body.ft-reading.ft-scroll #chat > .mes.ft-active .mes_block > .mes_text {
            width: 100% !important; height: auto !important; columns: auto !important; padding-bottom: 28px !important;
        }
        body.ft-reading #chat > .mes.ft-active .mes_text > p {
            margin: 0 0 var(--ft-para-gap) 0 !important; text-indent: var(--ft-indent) !important;
        }
        /* Anti-overlap fix for lists when first-line indent is enabled */
        body.ft-reading #chat > .mes.ft-active .mes_text :is(ul, ol) {
            margin: 0 0 var(--ft-para-gap) 0 !important; padding-left: 1.35em !important;
            text-indent: 0 !important; overflow: visible !important; max-height: none !important;
            break-inside: auto !important; -webkit-column-break-inside: auto !important;
        }
        body.ft-reading #chat > .mes.ft-active .mes_text :is(ul, ol) li,
        body.ft-reading #chat > .mes.ft-active .mes_text :is(ul, ol) p {
            text-indent: 0 !important; position: static !important;
            break-inside: auto !important; -webkit-column-break-inside: auto !important;
        }
        body.ft-reading #chat > .mes.ft-active .mes_text :is(q, blockquote, blockquote p) {
            color: var(--ft-quote) !important;
        }
        body.ft-reading[data-ft-qstyle="underline"] #chat > .mes.ft-active .mes_text q {
            text-decoration: underline dashed var(--ft-quote) 1.5px !important;
            text-underline-offset: 0.25em !important;
        }
        body.ft-reading[data-ft-qstyle="gradient"] #chat > .mes.ft-active .mes_text q {
            display: inline; padding: 0.08em 0.3em; border-radius: 6px;
            background: color-mix(in srgb, var(--ft-quote) 15%, transparent) !important;
        }
        /* Status cards with draggable right-edge slider */
        body.ft-reading:not(.ft-scroll) #chat > .mes.ft-active .mes_text :is(details.ft-rich-details, .ft-status-card, iframe) {
            zoom: var(--ft-status-scale, 1) !important; max-width: 100% !important; box-sizing: border-box !important;
            text-indent: 0 !important; isolation: isolate !important;
            break-inside: avoid !important; -webkit-column-break-inside: avoid !important;
        }
        body.ft-reading:not(.ft-scroll) #chat > .mes.ft-active .mes_text :is(details.ft-rich-details[open], .ft-status-card) {
            max-height: calc((var(--ft-vp-h, 72dvh) - 10px) / var(--ft-status-scale, 1)) !important;
            overflow-y: auto !important; overflow-x: hidden !important;
            overscroll-behavior-y: contain !important; -webkit-overflow-scrolling: touch !important;
            touch-action: pan-y !important; scrollbar-width: none !important;
        }
        body.ft-reading:not(.ft-scroll) #chat > .mes.ft-active .mes_text :is(details.ft-rich-details[open], .ft-status-card)::-webkit-scrollbar {
            display: none !important;
        }
        #ft-card-slider {
            position: fixed !important; z-index: 2147482900 !important; width: 28px !important;
            display: none; align-items: stretch !important; justify-content: center !important;
            padding: 4px 0 !important; box-sizing: border-box !important; touch-action: none !important;
        }
        body.ft-reading:not(.ft-scroll) #ft-card-slider.ft-visible { display: flex !important; }
        #ft-card-slider-track {
            position: relative !important; width: 4px !important; height: 100% !important;
            border-radius: 999px !important; background: color-mix(in srgb, var(--ft-ink) 16%, transparent) !important;
        }
        #ft-card-slider-thumb {
            position: absolute !important; left: 50% !important; top: 0; width: 8px !important; min-height: 36px !important;
            transform: translateX(-50%) !important; border-radius: 999px !important;
            background: color-mix(in srgb, var(--ft-ink) 48%, transparent) !important;
            transition: width 120ms ease, background-color 120ms ease !important;
        }
        #ft-card-slider.ft-dragging #ft-card-slider-thumb {
            width: 11px !important; background: color-mix(in srgb, var(--ft-ink) 82%, transparent) !important;
        }
    `;
    readStyle.disabled = true;
    document.head.appendChild(readStyle);

    // ============================================================
    // 2. Backdrop, Header, Footer, Card Slider
    // ============================================================
    const backdrop = document.createElement('div');
    backdrop.id = 'ft-backdrop';
    const backdropVeil = document.createElement('div');
    backdropVeil.id = 'ft-backdrop-veil';
    backdrop.appendChild(backdropVeil);
    document.body.appendChild(backdrop);

    const headerEl = document.createElement('div');
    headerEl.id = 'ft-header';
    headerEl.innerHTML = '<span id="ft-chap-title"></span><span id="ft-exit-link" style="cursor:pointer;padding:2px 6px;">✕ 退出</span>';

    const footerEl = document.createElement('div');
    footerEl.id = 'ft-footer';
    footerEl.innerHTML = '<span id="ft-foot-left"></span><span id="ft-foot-right"></span>';

    const cardSliderEl = document.createElement('div');
    cardSliderEl.id = 'ft-card-slider';
    cardSliderEl.innerHTML = '<div id="ft-card-slider-track"><div id="ft-card-slider-thumb"></div></div>';
    document.body.appendChild(cardSliderEl);
    const cardSliderTrack = cardSliderEl.querySelector('#ft-card-slider-track');
    const cardSliderThumb = cardSliderEl.querySelector('#ft-card-slider-thumb');
    const sliderState = { target: null, dragging: false, thumbH: 36 };

    function hideCardSlider() {
        sliderState.target = null;
        sliderState.dragging = false;
        cardSliderEl.classList.remove('ft-visible', 'ft-dragging');
    }

    function updateCardSliderThumb() {
        const tgt = sliderState.target;
        if (!tgt) return;
        const maxS = Math.max(0, tgt.scrollHeight - tgt.clientHeight);
        if (maxS <= 4) { hideCardSlider(); return; }
        const trackH = cardSliderTrack.clientHeight || 80;
        const ratio = Math.max(0.14, Math.min(0.85, tgt.clientHeight / Math.max(1, tgt.scrollHeight)));
        const thumbH = Math.max(36, Math.min(trackH - 12, Math.round(trackH * ratio)));
        sliderState.thumbH = thumbH;
        const frac = Math.max(0, Math.min(1, tgt.scrollTop / maxS));
        cardSliderThumb.style.height = thumbH + 'px';
        cardSliderThumb.style.top = Math.round(frac * Math.max(0, trackH - thumbH)) + 'px';
    }

    function applySliderClientY(clientY) {
        const tgt = sliderState.target;
        if (!tgt) return;
        const maxS = Math.max(0, tgt.scrollHeight - tgt.clientHeight);
        const tr = cardSliderTrack.getBoundingClientRect();
        if (!tr || tr.height <= 4 || maxS <= 0) return;
        const usable = Math.max(1, tr.height - sliderState.thumbH);
        const frac = Math.max(0, Math.min(1, (clientY - tr.top - sliderState.thumbH * 0.5) / usable));
        tgt.scrollTop = Math.round(frac * maxS);
        updateCardSliderThumb();
    }

    cardSliderEl.addEventListener('pointerdown', (e) => {
        if (!sliderState.target) return;
        e.preventDefault();
        e.stopPropagation();
        sliderState.dragging = true;
        cardSliderEl.classList.add('ft-dragging');
        try { cardSliderEl.setPointerCapture(e.pointerId); } catch (_) {}
        applySliderClientY(e.clientY);
    });
    cardSliderEl.addEventListener('pointermove', (e) => {
        if (!sliderState.dragging) return;
        e.preventDefault();
        applySliderClientY(e.clientY);
    });
    cardSliderEl.addEventListener('pointerup', () => {
        sliderState.dragging = false;
        cardSliderEl.classList.remove('ft-dragging');
    });
    cardSliderEl.addEventListener('pointercancel', () => {
        sliderState.dragging = false;
        cardSliderEl.classList.remove('ft-dragging');
    });

    function detectStatusCards(mes) {
        const text = getText(mes);
        if (!text) return;
        text.querySelectorAll('details').forEach((det) => {
            const rich = !!det.querySelector('iframe,table,svg,canvas,style,img,input,button,div,section,dl,hr') ||
                det.hasAttribute('style') || hasVisibleCardStyle(det);
            det.classList.toggle('ft-rich-details', rich);
        });
        Array.from(text.children).forEach((ch) => {
            if (['P','UL','OL','LI','H1','H2','H3','H4','H5','H6','DETAILS','STYLE','SCRIPT','HR','BR','IFRAME','BLOCKQUOTE'].includes(ch.tagName)) {
                ch.classList.remove('ft-status-card');
                return;
            }
            const pCount = ch.querySelectorAll('p').length;
            const liCount = ch.querySelectorAll('li').length;
            const tLen = (ch.textContent || '').replace(/\s+/g, '').length;
            const hasControls = !!ch.querySelector('input[type="checkbox"],input[type="radio"],button,[onclick],details,summary');
            const hasRichMedia = !!ch.querySelector('table,svg,canvas,iframe');
            const hasBox = hasVisibleCardStyle(ch);
            let isCard = false;
            if ((hasBox || hasControls || hasRichMedia) && !(liCount >= 2 && !hasBox && !hasControls) &&
                !(pCount >= 6 && tLen > 900 && !hasControls && !hasRichMedia) &&
                !(tLen > 2800 && !hasControls && !hasRichMedia)) {
                isCard = hasControls || (hasRichMedia && pCount <= 3) || (hasBox && tLen > 0);
            }
            ch.classList.toggle('ft-status-card', isCard);
        });
    }

    function syncCardSlider() {
        if (!state.enabled || settings.scrollMode || state.panelOpen || !state.active) {
            hideCardSlider();
            return;
        }
        const vp = getVp(state.active);
        const text = getText(state.active);
        if (!vp || !text) { hideCardSlider(); return; }
        const vr = vp.getBoundingClientRect();
        const cands = text.querySelectorAll('.ft-status-card, details.ft-rich-details[open]');
        let best = null, bestRect = null, bestH = 0;
        for (const c of cands) {
            if (c.tagName === 'DETAILS' && !c.open) continue;
            const r = c.getBoundingClientRect();
            if (!r || r.width < 60 || r.height < 80) continue;
            if (r.right <= vr.left + 12 || r.left >= vr.right - 12) continue;
            if (c.scrollHeight <= c.clientHeight + 8) continue;
            if (r.height > bestH) { bestH = r.height; best = c; bestRect = r; }
        }
        if (!best || !bestRect) { hideCardSlider(); return; }
        const visTop = Math.max(vr.top + 8, bestRect.top + 10);
        const visBot = Math.min(vr.bottom - 8, bestRect.bottom - 10);
        const leftPx = Math.max(8, Math.min(window.innerWidth - 28, Math.round(Math.min(vr.right, bestRect.right) - 24)));
        sliderState.target = best;
        cardSliderEl.style.left = leftPx + 'px';
        cardSliderEl.style.top = Math.round(visTop) + 'px';
        cardSliderEl.style.height = Math.max(64, Math.round(visBot - visTop)) + 'px';
        cardSliderEl.classList.add('ft-visible');
        updateCardSliderThumb();
    }

    document.addEventListener('scroll', (e) => {
        if (!state.enabled) return;
        if (sliderState.target && e.target === sliderState.target && !sliderState.dragging) {
            updateCardSliderThumb();
        }
    }, true);

    // ============================================================
    // 3. Reading Layout & Pagination
    // ============================================================
    function applyThemeVars() {
        const r = document.documentElement.style;
        r.setProperty('--ft-ink', settings.inkHex);
        r.setProperty('--ft-quote', settings.quoteHex);
        r.setProperty('--ft-font-size', settings.fontSize + 'px');
        r.setProperty('--ft-line-height', String(settings.lineHeight));
        r.setProperty('--ft-para-gap', settings.paraGap + 'em');
        r.setProperty('--ft-indent', settings.firstIndent ? '2em' : '0em');
        r.setProperty('--ft-pad-h', settings.padH + 'px');
        r.setProperty('--ft-status-scale', (settings.statusScale / 100).toFixed(2));
        document.body.classList.toggle('ft-scroll', !!settings.scrollMode);
        document.body.setAttribute('data-ft-qstyle', settings.quoteStyle || 'none');

        if (state.enabled) {
            backdrop.style.display = 'block';
            backdrop.style.backgroundColor = settings.paperHex;
            if (settings.wallpaperEnabled && settings.wallpaperDataUrl) {
                backdrop.style.backgroundImage = `url("${settings.wallpaperDataUrl}")`;
                const veilDark = isDarkHex(settings.paperHex);
                const alpha = Math.max(0, Math.min(0.85, (settings.wallpaperVeil || 0) / 100));
                backdropVeil.style.background = veilDark
                    ? `rgba(20,18,16,${alpha})`
                    : `rgba(245,241,234,${alpha})`;
            } else {
                backdrop.style.backgroundImage = 'none';
                backdropVeil.style.background = 'transparent';
            }
        } else {
            backdrop.style.display = 'none';
        }
    }

    function layoutActive() {
        if (!state.enabled) return;
        const chat = getChat();
        if (!chat) return;
        if (chat.firstElementChild !== headerEl) chat.prepend(headerEl);
        if (chat.lastElementChild !== footerEl) chat.appendChild(footerEl);

        const list = getMessages();
        if (!list.length) return;
        if (!state.active || !chat.contains(state.active)) {
            state.active = list[list.length - 1];
            state.page = 0;
        }
        list.forEach((m) => m.classList.toggle('ft-active', m === state.active));
        detectStatusCards(state.active);

        const vp = getVp(state.active);
        const text = getText(state.active);
        if (!vp || !text) return;

        const cw = Math.floor(state.active.getBoundingClientRect().width || vp.clientWidth || 320);
        const vpH = Math.floor(vp.clientHeight || window.innerHeight * 0.76);
        vp.style.setProperty('--ft-vp-w', cw + 'px');
        vp.style.setProperty('--ft-vp-h', vpH + 'px');
        text.style.setProperty('--ft-col-w', cw + 'px');

        const mesIdx = list.indexOf(state.active);
        const titleEl = document.getElementById('ft-chap-title');
        const chName = state.active.getAttribute('ch_name') || '';
        if (titleEl) titleEl.textContent = `第 ${mesIdx + 1} 章` + (chName ? ` · ${chName}` : '');

        const lEl = document.getElementById('ft-foot-left');
        const rEl = document.getElementById('ft-foot-right');
        const wc = (text.textContent || '').replace(/\s+/g, '').length;
        if (lEl) lEl.textContent = wc + ' 字';

        if (settings.scrollMode) {
            vp.scrollLeft = 0;
            if (rEl) rEl.textContent = '滚动模式';
            hideCardSlider();
        } else {
            const tp = Math.max(1, Math.ceil((vp.scrollWidth + 24) / (cw + 40)));
            state.page = Math.max(0, Math.min(state.page, tp - 1));
            vp.scrollLeft = state.page * (cw + 40);
            if (rEl) rEl.textContent = `${state.page + 1} / ${tp}`;
            setTimeout(syncCardSlider, 60);
        }
    }

    function turnPage(dir) {
        if (!state.enabled || settings.scrollMode || !state.active) return;
        const vp = getVp(state.active);
        const cw = Math.floor(state.active.getBoundingClientRect().width || (vp ? vp.clientWidth : 320));
        const tp = vp ? Math.max(1, Math.ceil((vp.scrollWidth + 24) / (cw + 40))) : 1;
        const nextP = state.page + dir;
        if (nextP >= 0 && nextP < tp) {
            state.page = nextP;
            layoutActive();
            return;
        }
        const list = getMessages();
        const idx = list.indexOf(state.active);
        const targetMes = list[idx + dir];
        if (!targetMes) return;
        state.active = targetMes;
        state.page = 0;
        layoutActive();
        if (dir < 0) {
            const nvp = getVp(state.active);
            const ncw = Math.floor(state.active.getBoundingClientRect().width || (nvp ? nvp.clientWidth : 320));
            const ntp = nvp ? Math.max(1, Math.ceil((nvp.scrollWidth + 24) / (ncw + 40))) : 1;
            state.page = Math.max(0, ntp - 1);
            layoutActive();
        }
    }

    function setReadingMode(on) {
        state.enabled = !!on;
        readStyle.disabled = !state.enabled;
        document.documentElement.classList.toggle('ft-lock', state.enabled);
        document.body.classList.toggle('ft-reading', state.enabled);
        applyThemeVars();
        syncFabAppearance();

        if (!state.enabled) {
            hideCardSlider();
            if (state.chatObs) { try { state.chatObs.disconnect(); } catch (_) {} state.chatObs = null; }
            if (headerEl.parentNode) headerEl.remove();
            if (footerEl.parentNode) footerEl.remove();
            getMessages().forEach((m) => {
                m.classList.remove('ft-active');
                const v = getVp(m), t = getText(m);
                if (v) { v.style.removeProperty('--ft-vp-w'); v.style.removeProperty('--ft-vp-h'); v.scrollLeft = 0; }
                if (t) t.style.removeProperty('--ft-col-w');
            });
            const ch = getChat();
            if (ch) ch.scrollTop = ch.scrollHeight;
        } else {
            const chat = getChat();
            if (chat) {
                state.chatObs = new MutationObserver(() => {
                    if (state.enabled) layoutActive();
                });
                state.chatObs.observe(chat, { childList: true, subtree: true });
            }
            layoutActive();
            requestAnimationFrame(layoutActive);
        }
    }

    headerEl.querySelector('#ft-exit-link').addEventListener('click', (e) => {
        e.stopPropagation();
        setReadingMode(false);
    });

    // Tap left/right/center in reading mode
    document.addEventListener('click', (e) => {
        if (!state.enabled || state.panelOpen) return;
        if (e.target.closest('#ft-fab, #ft-panel-mask, #ft-card-slider, #ft-header, a, button, summary, input, textarea, .ft-status-card, details.ft-rich-details')) return;
        const rx = e.clientX / Math.max(1, window.innerWidth);
        if (rx < 0.30) turnPage(-1);
        else if (rx > 0.70) turnPage(1);
        else openPanel();
    });

    let swipeSX = 0, swipeSY = 0, swipeTracking = false;
    document.addEventListener('touchstart', (e) => {
        if (!state.enabled || settings.scrollMode || state.panelOpen || !e.touches.length) return;
        if (e.target.closest('#ft-fab, #ft-panel-mask, #ft-card-slider, .ft-status-card, details.ft-rich-details')) return;
        swipeSX = e.touches[0].clientX;
        swipeSY = e.touches[0].clientY;
        swipeTracking = true;
    }, { passive: true });
    document.addEventListener('touchend', (e) => {
        if (!swipeTracking || !e.changedTouches.length) return;
        swipeTracking = false;
        const dx = e.changedTouches[0].clientX - swipeSX;
        const dy = e.changedTouches[0].clientY - swipeSY;
        if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.3) {
            turnPage(dx < 0 ? 1 : -1);
        }
    }, { passive: true });

    window.addEventListener('resize', () => {
        positionFab();
        if (state.enabled) layoutActive();
    });

    // ============================================================
    // 4. Floating Book Ball (白天模式 / 黑色模式 + 拖动贴边)
    // ============================================================
    const fab = document.createElement('div');
    fab.id = 'ft-fab';
    fab.title = 'FolioTavern 阅读器';
    fab.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path></svg>`;
    document.body.appendChild(fab);

    function positionFab() {
        const h = window.innerHeight || 700;
        const y = Math.round(Math.max(16, Math.min(h - 60, settings.floatY * (h - 60))));
        fab.style.top = y + 'px';
        if (settings.floatSide === 'left') {
            fab.style.left = '8px';
            fab.style.right = 'auto';
        } else {
            fab.style.right = '8px';
            fab.style.left = 'auto';
        }
    }

    function scheduleFabTuck() {
        if (state.tuckTimer) clearTimeout(state.tuckTimer);
        fab.classList.remove('ft-tucked-left', 'ft-tucked-right');
        if (!settings.floatDock) return;
        state.tuckTimer = setTimeout(() => {
            if (!settings.floatDock) return;
            fab.classList.add(settings.floatSide === 'left' ? 'ft-tucked-left' : 'ft-tucked-right');
        }, 2200);
    }

    function syncFabAppearance() {
        fab.classList.toggle('ft-dark', settings.floatTheme === 'dark');
        fab.classList.toggle('ft-light', settings.floatTheme !== 'dark');
        fab.classList.toggle('ft-hidden', !!(settings.hideFloat && state.enabled));
        positionFab();
        scheduleFabTuck();
    }

    let fabDown = false, fabMoved = false, fabStartX = 0, fabStartY = 0, fabOrigTop = 0;
    fab.addEventListener('pointerdown', (e) => {
        fabDown = true;
        fabMoved = false;
        fabStartX = e.clientX;
        fabStartY = e.clientY;
        fabOrigTop = parseFloat(fab.style.top) || 200;
        if (state.tuckTimer) clearTimeout(state.tuckTimer);
        fab.classList.remove('ft-tucked-left', 'ft-tucked-right');
        try { fab.setPointerCapture(e.pointerId); } catch (_) {}
    });
    fab.addEventListener('pointermove', (e) => {
        if (!fabDown) return;
        const dx = e.clientX - fabStartX;
        const dy = e.clientY - fabStartY;
        if (!fabMoved && Math.hypot(dx, dy) > 8) fabMoved = true;
        if (fabMoved) {
            const h = window.innerHeight || 700;
            const ny = Math.max(16, Math.min(h - 60, fabOrigTop + dy));
            fab.style.top = ny + 'px';
            fab.style.left = Math.max(4, Math.min(window.innerWidth - 48, e.clientX - 22)) + 'px';
            fab.style.right = 'auto';
        }
    });
    fab.addEventListener('pointerup', (e) => {
        if (!fabDown) return;
        fabDown = false;
        if (!fabMoved) {
            if (!state.enabled) setReadingMode(true);
            else openPanel();
            scheduleFabTuck();
        } else {
            const h = window.innerHeight || 700;
            const curTop = parseFloat(fab.style.top) || fabOrigTop;
            settings.floatSide = (e.clientX >= window.innerWidth * 0.5) ? 'right' : 'left';
            settings.floatY = Math.max(0.05, Math.min(0.92, curTop / Math.max(1, h - 60)));
            saveSettings();
            syncFabAppearance();
        }
    });

    // ============================================================
    // 5. Settings Drawer Panel
    // ============================================================
    const panelMask = document.createElement('div');
    panelMask.id = 'ft-panel-mask';
    const panel = document.createElement('div');
    panel.id = 'ft-panel';
    panelMask.appendChild(panel);
    document.body.appendChild(panelMask);

    panelMask.addEventListener('click', (e) => {
        if (e.target === panelMask) closePanel();
    });

    function closePanel() {
        state.panelOpen = false;
        panelMask.classList.remove('open');
        if (state.enabled) setTimeout(syncCardSlider, 60);
    }

    function openPanel() {
        state.panelOpen = true;
        hideCardSlider();
        renderPanel();
        panelMask.classList.add('open');
    }

    function renderPanel() {
        const darkUI = isDarkHex(settings.paperHex);
        panel.className = darkUI ? 'ft-p-dark' : 'ft-p-light';
        panel.innerHTML = `
            <button id="ft-toggle-read-btn" class="ft-btn-primary">${state.enabled ? '退出小说阅读模式（回到酒馆）' : '进入小说阅读模式'}</button>

            <div class="ft-row">
                <span>悬浮球外观</span>
                <div class="ft-seg">
                    <button data-fabtheme="light" class="${settings.floatTheme !== 'dark' ? 'active' : ''}">白天模式</button>
                    <button data-fabtheme="dark" class="${settings.floatTheme === 'dark' ? 'active' : ''}">黑色模式</button>
                </div>
            </div>

            <div class="ft-row">
                <span>悬浮球自动贴边收起</span>
                <input id="ft-opt-dock" type="checkbox" ${settings.floatDock ? 'checked' : ''} />
            </div>

            <div class="ft-row">
                <span>阅读时隐藏悬浮球（点屏幕中央唤出设置）</span>
                <input id="ft-opt-hide" type="checkbox" ${settings.hideFloat ? 'checked' : ''} />
            </div>

            <div class="ft-row">
                <span>阅读方式</span>
                <div class="ft-seg">
                    <button data-scroll="0" class="${!settings.scrollMode ? 'active' : ''}">左右分页</button>
                    <button data-scroll="1" class="${settings.scrollMode ? 'active' : ''}">上下滚动</button>
                </div>
            </div>

            <div class="ft-row">
                <span>首行缩进（2字符·防重叠）</span>
                <input id="ft-opt-indent" type="checkbox" ${settings.firstIndent ? 'checked' : ''} />
            </div>

            <div class="ft-row">
                <span>字号 <b id="ft-v-fs">${settings.fontSize}px</b></span>
                <input id="ft-r-fs" class="ft-range" type="range" min="13" max="28" step="1" value="${settings.fontSize}" />
            </div>

            <div class="ft-row">
                <span>行高 <b id="ft-v-lh">${settings.lineHeight.toFixed(1)}</b></span>
                <input id="ft-r-lh" class="ft-range" type="range" min="1.3" max="2.6" step="0.1" value="${settings.lineHeight}" />
            </div>

            <div class="ft-row">
                <span>状态栏缩放 <b id="ft-v-sc">${settings.statusScale}%</b></span>
                <input id="ft-r-sc" class="ft-range" type="range" min="70" max="115" step="5" value="${settings.statusScale}" />
            </div>

            <div class="ft-row">
                <span>对话样式</span>
                <div class="ft-seg">
                    <button data-qstyle="none" class="${settings.quoteStyle === 'none' ? 'active' : ''}">默认</button>
                    <button data-qstyle="underline" class="${settings.quoteStyle === 'underline' ? 'active' : ''}">虚线</button>
                    <button data-qstyle="gradient" class="${settings.quoteStyle === 'gradient' ? 'active' : ''}">柔光</button>
                </div>
            </div>

            <div class="ft-presets">
                ${PRESETS.map((p, idx) => `<button class="ft-preset-btn" data-preset="${idx}" style="background:${p.paper};color:${p.ink};">${p.name}</button>`).join('')}
            </div>

            <div class="ft-row">
                <span>本地壁纸</span>
                <div style="display:flex;gap:6px;align-items:center;">
                    <input id="ft-wp-file" type="file" accept="image/*" style="display:none;" />
                    <button id="ft-wp-pick" style="padding:5px 10px;border-radius:8px;border:1px solid rgba(128,128,128,0.3);background:transparent;color:inherit;cursor:pointer;">+ 导入图片</button>
                    ${settings.wallpaperDataUrl ? `<button id="ft-wp-clear" style="padding:5px 8px;border-radius:8px;border:1px solid rgba(128,128,128,0.3);background:transparent;color:inherit;cursor:pointer;">清除</button>` : ''}
                </div>
            </div>
        `;

        panel.querySelector('#ft-toggle-read-btn').onclick = () => {
            closePanel();
            setReadingMode(!state.enabled);
        };
        panel.querySelectorAll('[data-fabtheme]').forEach((b) => {
            b.onclick = () => {
                settings.floatTheme = b.getAttribute('data-fabtheme');
                saveSettings();
                syncFabAppearance();
                renderPanel();
            };
        });
        panel.querySelector('#ft-opt-dock').onchange = (e) => {
            settings.floatDock = !!e.target.checked;
            saveSettings();
            syncFabAppearance();
        };
        panel.querySelector('#ft-opt-hide').onchange = (e) => {
            settings.hideFloat = !!e.target.checked;
            saveSettings();
            syncFabAppearance();
        };
        panel.querySelectorAll('[data-scroll]').forEach((b) => {
            b.onclick = () => {
                settings.scrollMode = b.getAttribute('data-scroll') === '1';
                saveSettings();
                applyThemeVars();
                if (state.enabled) layoutActive();
                renderPanel();
            };
        });
        panel.querySelector('#ft-opt-indent').onchange = (e) => {
            settings.firstIndent = !!e.target.checked;
            saveSettings();
            applyThemeVars();
            if (state.enabled) layoutActive();
        };
        panel.querySelector('#ft-r-fs').oninput = (e) => {
            settings.fontSize = Number(e.target.value);
            panel.querySelector('#ft-v-fs').textContent = settings.fontSize + 'px';
            saveSettings();
            applyThemeVars();
            if (state.enabled) layoutActive();
        };
        panel.querySelector('#ft-r-lh').oninput = (e) => {
            settings.lineHeight = Number(e.target.value);
            panel.querySelector('#ft-v-lh').textContent = settings.lineHeight.toFixed(1);
            saveSettings();
            applyThemeVars();
            if (state.enabled) layoutActive();
        };
        panel.querySelector('#ft-r-sc').oninput = (e) => {
            settings.statusScale = Number(e.target.value);
            panel.querySelector('#ft-v-sc').textContent = settings.statusScale + '%';
            saveSettings();
            applyThemeVars();
            if (state.enabled) layoutActive();
        };
        panel.querySelectorAll('[data-qstyle]').forEach((b) => {
            b.onclick = () => {
                settings.quoteStyle = b.getAttribute('data-qstyle');
                saveSettings();
                applyThemeVars();
                renderPanel();
            };
        });
        panel.querySelectorAll('[data-preset]').forEach((b) => {
            b.onclick = () => {
                const p = PRESETS[Number(b.getAttribute('data-preset'))];
                if (!p) return;
                settings.paperHex = p.paper;
                settings.inkHex = p.ink;
                settings.quoteHex = p.quote;
                settings.wallpaperEnabled = false;
                saveSettings();
                applyThemeVars();
                renderPanel();
            };
        });
        const fileInp = panel.querySelector('#ft-wp-file');
        panel.querySelector('#ft-wp-pick').onclick = () => fileInp.click();
        fileInp.onchange = (e) => {
            const f = e.target.files && e.target.files[0];
            if (!f) return;
            const reader = new FileReader();
            reader.onload = () => {
                settings.wallpaperDataUrl = String(reader.result || '');
                settings.wallpaperEnabled = true;
                saveSettings();
                applyThemeVars();
                renderPanel();
            };
            reader.readAsDataURL(f);
        };
        const clrBtn = panel.querySelector('#ft-wp-clear');
        if (clrBtn) {
            clrBtn.onclick = () => {
                settings.wallpaperDataUrl = '';
                settings.wallpaperEnabled = false;
                saveSettings();
                applyThemeVars();
                renderPanel();
            };
        }
    }

    syncFabAppearance();
})();
