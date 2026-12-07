/**
 * ====================================================================
 * ATTech Web - Main Application Logic & Initialization (app.js)
 * ====================================================================
 */

let searchDebounceTimer = null;

function updateSearchLayout(isSearching) {
    const partnerSection = document.getElementById('section-partner');
    const directorySidebar = document.getElementById('directory-sidebar') || document.querySelector('#section-directory-finder aside');
    const directoryMain = document.getElementById('directory-main');
    const isProductDetail = document.body.classList.contains('is-product-detail');

    if (isSearching) {
        document.body.classList.add('is-searching');
    } else {
        document.body.classList.remove('is-searching');
    }

    if (partnerSection) {
        if (isSearching || isProductDetail) partnerSection.classList.add('hidden');
        else partnerSection.classList.remove('hidden');
    }
    if (directorySidebar) {
        if (isSearching || isProductDetail) directorySidebar.classList.add('hidden');
        else directorySidebar.classList.remove('hidden');
    }
    if (directoryMain) {
        if (isSearching) directoryMain.classList.add('w-full');
        else directoryMain.classList.remove('w-full');
    }
}

function closeSearchAutocomplete() {
    const el = document.getElementById('search-autocomplete-dropdown');
    if (el) el.remove();
}

function getActiveSearchInput() {
    const active = document.activeElement;
    if (active && active.classList && active.classList.contains('global-search-input')) {
        return active;
    }
    const inputs = Array.from(document.querySelectorAll('.global-search-input'));
    return inputs.find(el => el.offsetParent !== null) || inputs[0] || null;
}

function renderSearchAutocomplete(query) {
    const tokens = SearchEngine.parseTokens(query);
    if (tokens.length === 0) {
        closeSearchAutocomplete();
        return;
    }
    const input = getActiveSearchInput();
    if (!input) return;

    const { items, isPartial } = SearchEngine.searchAllUniqueProducts(
        tokens, AppState.configs, AppState.allProductsCache, partnerConfigMap
    );

    closeSearchAutocomplete();

    const rect = input.getBoundingClientRect();
    const dropdown = document.createElement('div');
    dropdown.id = 'search-autocomplete-dropdown';
    dropdown.style.position = 'fixed';
    dropdown.style.top = `${rect.bottom + 6}px`;
    dropdown.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - 360))}px`;
    dropdown.style.width = `${Math.max(rect.width, Math.min(440, window.innerWidth - 24))}px`;
    dropdown.style.zIndex = '9999';
    dropdown.className = 'bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden text-left';

    if (items.length === 0) {
        dropdown.innerHTML = `
            <div class="p-4 text-center text-sm text-slate-500">
                <i class="fa-solid fa-magnifying-glass mr-1.5 text-slate-400"></i>
                找不到符合「<strong class="text-slate-800">${query.replace(/</g, '&lt;')}</strong>」的產品
            </div>`;
        document.body.appendChild(dropdown);
        return;
    }

    const topItems = items.slice(0, 7);
    const listHtml = topItems.map(({ product: p, primaryLine, lines }) => {
        const rawName = (p.product_name || p.name || '').trim();
        const rawComp = p.composition_zh || p.chemical_component || p.composition_en || '';
        const prodUrl = (typeof getProductUrl === 'function')
            ? getProductUrl(rawName, primaryLine.partnerName, primaryLine.lineKey)
            : `products/${primaryLine.partnerName.toLowerCase()}/${primaryLine.lineKey}/${encodeURIComponent(rawName)}/`;
        const badges = lines.slice(0, 2).map(l =>
            `<span class="text-[11px] bg-blue-50 text-blue-800 px-1.5 py-0.5 rounded font-semibold">${l.lineTitle}</span>`
        ).join('');
        const extraCount = lines.length > 2 ? `<span class="text-[11px] text-slate-400">+${lines.length - 2}</span>` : '';

        return `
            <a href="${prodUrl}"
               class="flex items-start justify-between gap-3 px-3.5 py-2.5 hover:bg-blue-50/70 border-b border-slate-100 transition-colors no-underline">
                <div class="min-w-0 flex-1">
                    <div class="text-sm font-extrabold text-blue-950 truncate">${SearchEngine.highlight(rawName, tokens)}</div>
                    ${rawComp ? `<div class="text-xs text-slate-500 truncate mt-0.5">${SearchEngine.highlight(rawComp, tokens)}</div>` : ''}
                </div>
                <div class="flex flex-wrap items-center justify-end gap-1 shrink-0 max-w-[45%]">
                    ${badges}${extraCount}
                </div>
            </a>`;
    }).join('');

    const safeQ = query.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    dropdown.innerHTML = `
        ${isPartial ? `<div class="px-3.5 py-1.5 bg-amber-50 text-amber-800 text-xs font-semibold border-b border-amber-100">顯示部分符合關鍵字之推薦產品</div>` : ''}
        <div class="max-h-80 overflow-y-auto">${listHtml}</div>
        <button type="button" onclick="executeFullSearch('${safeQ}')"
                class="w-full px-3.5 py-2.5 bg-slate-50 hover:bg-blue-50 text-blue-900 text-xs font-bold flex items-center justify-between transition-colors border-t border-slate-200 cursor-pointer">
            <span>查看全部 ${items.length} 筆不重複產品結果</span>
            <span class="text-slate-400 font-medium">按 Enter ↵</span>
        </button>`;
    document.body.appendChild(dropdown);
}

async function executeFullSearch(queryVal) {
    const query = (queryVal || '').trim();
    closeSearchAutocomplete();
    AppState.searchQuery = query;

    if (query !== '') {
        updateSearchLayout(true);
        switchTab('products', false, false);
        await loadAllBrandsData();
        renderGroupedSearchResults(query);
        updateHashRoute(false);

        if (typeof gtag === 'function') {
            gtag('event', 'search', { search_term: query });
        }
        if (window.ATTechAttribution) {
            window.ATTechAttribution.trackEvent('search', query);
        }
    } else {
        updateSearchLayout(false);
        renderProducts();
        updateHashRoute(false);
    }
}

function debouncedSearch(val) {
    document.querySelectorAll('.global-search-input').forEach(input => {
        if (input.value !== val) input.value = val;
    });

    const query = val.trim();
    clearTimeout(searchDebounceTimer);

    if (query === '') {
        closeSearchAutocomplete();
        if (AppState.searchQuery) {
            AppState.searchQuery = '';
            updateSearchLayout(false);
            renderProducts();
            updateHashRoute(false);
        }
        return;
    }

    searchDebounceTimer = setTimeout(async () => {
        await loadAllBrandsData();
        renderSearchAutocomplete(query);
    }, 180);
}

document.addEventListener('keydown', (e) => {
    if (e.target && e.target.classList && e.target.classList.contains('global-search-input')) {
        if (e.key === 'Enter') {
            e.preventDefault();
            executeFullSearch(e.target.value);
        } else if (e.key === 'Escape') {
            closeSearchAutocomplete();
        }
    }
});

document.addEventListener('click', (e) => {
    if (!e.target.closest('#search-autocomplete-dropdown') && !e.target.closest('.global-search-input')) {
        closeSearchAutocomplete();
    }
});

function removeSearchToken(tokenToRemove) {
    const tokens = SearchEngine.parseTokens(AppState.searchQuery);
    const newTokens = tokens.filter(t => t.toLowerCase() !== tokenToRemove.toLowerCase());
    const newQuery = newTokens.join(' ');
    AppState.searchQuery = newQuery;
    document.querySelectorAll('.global-search-input').forEach(input => input.value = newQuery);

    if (newQuery !== '') {
        updateSearchLayout(true);
        renderGroupedSearchResults(newQuery);
        updateHashRoute(false);
    } else {
        updateSearchLayout(false);
        renderProducts();
        updateHashRoute(false);
    }
}

function renderGroupedSearchResults(query) {
    const table = document.querySelector('.table-container table');
    const overviewEl = document.getElementById('brand-overview-cards');
    if (overviewEl) overviewEl.remove();
    if (table) table.classList.remove('hidden');
    updateSearchLayout(true);
    updateRatingLegend();
    updateProductLineNotice();
    const tokens = SearchEngine.parseTokens(query);
    const tbody = document.getElementById('directory-matrix-body');
    const thead = document.querySelector('table thead');
    const t = uiText[AppState.lang];

    const pathElem = document.getElementById('dir-current-path');
    if (tokens.length > 0) {
        const chipsHtml = tokens.map(tok => `
            <span class="inline-flex items-center gap-1 bg-blue-100 text-blue-950 border border-blue-200 px-2.5 py-0.5 rounded-full text-xs font-semibold shadow-2xs transition-all">
                <i class="fa-solid fa-tag text-[10px] text-blue-600"></i>
                <span>${tok.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</span>
                <button type="button" onclick="removeSearchToken('${tok.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}')" class="ml-0.5 text-blue-500 hover:text-red-600 rounded-full w-3.5 h-3.5 flex items-center justify-center transition-colors" title="移除關鍵字 ${tok}" aria-label="移除關鍵字 ${tok}">
                    <i class="fa-solid fa-xmark text-[10px]"></i>
                </button>
            </span>
        `).join('');

        pathElem.innerHTML = `
            <div class="flex flex-wrap items-center gap-1.5 py-0.5">
                <span class="text-blue-950 f-weight-bold shrink-0">${t.global_search_results || '全域搜尋結果：'}</span>
                <div class="flex flex-wrap items-center gap-1.5">${chipsHtml}</div>
                ${tokens.length > 1 ? `
                    <button type="button" onclick="resetFilters()" class="text-xs text-slate-500 hover:text-red-600 underline font-medium ml-1 transition-colors">
                        清除全部
                    </button>
                ` : ''}
            </div>
        `;
    } else {
        pathElem.innerHTML = `<span class="text-blue-950 f-weight-bold">${t.global_search_results || '全域搜尋結果：'}</span> "${query}"`;
    }

    const { items: uniqueResults, isPartial } = SearchEngine.searchAllUniqueProducts(
        tokens, AppState.configs, AppState.allProductsCache, partnerConfigMap
    );

    const totalMatchCount = uniqueResults.length;
    let groupedHTML = '';
    let mobileCardsHTML = '';

    const mobileCardsEl = document.getElementById('mobile-product-cards');
    const viewToggleEl = document.getElementById('mobile-view-toggle');
    if (viewToggleEl) viewToggleEl.classList.remove('hidden');

    if (thead) {
        thead.innerHTML = `
    <tr class="bg-slate-100 border-b border-slate-300 text-slate-900 f-weight-bold select-none f-size-sm">
        <th class="py-3 px-3.5 w-[24%]">產品名稱 / 成分</th>
        <th class="py-3 px-3.5 w-[32%]">主要特性 / 關鍵規格</th>
        <th class="py-3 px-3.5 w-[28%]">主要用途 / 適用分類</th>
        <th class="py-3 px-3.5 w-[16%] text-center">所屬品牌與操作</th>
    </tr>`;
    }

    if (isPartial && totalMatchCount > 0) {
        groupedHTML += `
            <tr class="bg-amber-50 border-b border-amber-200 text-amber-900 f-size-xs">
                <td colspan="4" class="py-2 px-4 font-semibold">
                    <i class="fa-solid fa-circle-info mr-1.5 text-amber-600"></i>
                    找不到同時符合所有關鍵字的產品，以下為部分符合「${tokens.join('、')}」的推薦結果：
                </td>
            </tr>`;
    }

    const formatProductSpecs = (p, appData) => {
        const direct = p.properties || p.performance || p.features || '';
        if (direct && direct !== '—') return direct;
        const desc = appData.performance_descriptions_zh || p.performance_descriptions_zh;
        if (desc && typeof desc === 'object') {
            const vals = Object.values(desc).filter(v => v && typeof v === 'string').slice(0, 3);
            if (vals.length > 0) return vals.join('；');
        }
        const tp = p.typical_properties || {};
        const pairs = [];
        if (tp.physical_form || p.appearance) pairs.push(`外觀：${tp.physical_form || p.appearance}`);
        if (tp.melt_point_c) pairs.push(`熔點：${tp.melt_point_c}°C`);
        if (tp.softening_point_c) pairs.push(`軟化點：${tp.softening_point_c}°C`);
        if (tp.particle_size_d50_um) pairs.push(`粒徑 D50：${tp.particle_size_d50_um} μm`);
        if (tp.solid_content) pairs.push(`固含量：${tp.solid_content}%`);
        if (tp.hydroxyl_value) pairs.push(`羥值：${tp.hydroxyl_value}`);
        if (tp.acid_value) pairs.push(`酸價：${tp.acid_value}`);
        if (tp.active_content || p.active_content) pairs.push(`有效成分：${tp.active_content || p.active_content}`);
        return pairs.length > 0 ? pairs.join(' ｜ ') : '—';
    };

    uniqueResults.forEach(({ product: p, primaryLine, lines }) => {
        const appData = getAppSpecificData(p, primaryLine.lineKey);
        const rawName = p.product_name || '—';
        const rawComp = p.composition_zh || p.chemical_component || p.composition_en || '—';
        const rawProps = formatProductSpecs(p, appData);
        const rawUsage = p.main_usage || p.application_fields_zh || (appData.featured_categories || []).join(', ') || (p.featured_categories || []).join(', ') || '';

        const highlightedName = SearchEngine.highlight(rawName, tokens);
        const highlightedComp = SearchEngine.highlight(rawComp, tokens);
        const highlightedProps = SearchEngine.highlight(rawProps, tokens);
        const highlightedUsage = rawUsage ? SearchEngine.highlight(rawUsage, tokens) : '';
        const safeTitleName = rawName.replace(/"/g, '&quot;');

        const lineBadgesHtml = lines.map(l =>
            `<button type="button" onclick="navigateToCategory('${l.partnerName}', '${l.lineKey}', 'all')"
                     class="text-[11px] bg-blue-50 hover:bg-blue-100 text-blue-900 border border-blue-200 px-2 py-0.5 rounded font-semibold transition-colors">${l.lineTitle}</button>`
        ).join(' ');

        groupedHTML += `
            <tr class="hover:bg-blue-50/50 border-b border-gray-200 f-size-sm transition-colors">
                <td class="py-3 px-3.5 f-weight-bold text-slate-900 align-top">
                    <div class="flex flex-col items-start gap-1 w-full">
                        <div class="min-w-0 w-full">
                            <div class="text-blue-950 f-weight-extrabold f-size-sm break-words leading-snug">${highlightedName}</div>
                            <div class="f-size-xs text-slate-600 f-weight-normal mt-0.5 break-words">${highlightedComp}</div>
                        </div>
                        ${renderCompareIcon(p, primaryLine.partnerName, primaryLine.lineKey)}
                    </div>
                </td>
                <td class="py-3 px-3.5 text-slate-800 f-weight-normal align-top leading-relaxed whitespace-pre-line">${highlightedProps}</td>
                <td class="py-3 px-3.5 text-slate-800 f-weight-normal align-top leading-relaxed">
                    ${highlightedUsage ? `<div class="mb-1.5 whitespace-pre-line">${highlightedUsage}</div>` : ''}
                    <div class="flex flex-wrap gap-1">${lineBadgesHtml}</div>
                </td>
                <td class="py-3 px-3.5 text-slate-600 align-top text-center">
                    <div class="flex flex-col items-center gap-1.5">
                        <span class="f-size-xs text-slate-700 f-weight-bold">${primaryLine.brandName}</span>
                        <button onclick="navigateToCategory('${primaryLine.partnerName}', '${primaryLine.lineKey}', 'all', decodeURIComponent('${encodeURIComponent(rawName).replace(/'/g, '%27')}'))"
                                title="查看 ${safeTitleName} 詳細資訊"
                                aria-label="查看 ${safeTitleName} 詳細資訊"
                                class="px-2.5 py-1 bg-white hover:bg-blue-50 border border-blue-300 text-blue-950 rounded f-weight-bold f-size-xs shadow-sm flex items-center gap-1 transition-all active:scale-95">
                            <i class="fa-solid fa-circle-info f-size-xs text-blue-700" aria-hidden="true"></i>
                            <span>詳細資訊</span>
                        </button>
                    </div>
                </td>
            </tr>`;

        mobileCardsHTML += `
            <article class="mobile-product-card bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
                <div class="flex items-start justify-between gap-2.5">
                    <div class="min-w-0 flex-1">
                        <div class="text-base font-extrabold text-blue-950 break-words leading-snug">${highlightedName}</div>
                        <div class="text-xs text-slate-600 mt-0.5 break-words">${highlightedComp}</div>
                    </div>
                    <div class="shrink-0 -mt-1">
                        ${renderCompareIcon(p, primaryLine.partnerName, primaryLine.lineKey)}
                    </div>
                </div>
                <div class="mt-2.5 pt-2.5 border-t border-slate-100 text-xs text-slate-700 leading-relaxed whitespace-pre-line">${highlightedProps}</div>
                ${highlightedUsage ? `<div class="mt-2 text-xs text-slate-600 leading-relaxed"><span class="font-semibold text-slate-700">用途：</span>${highlightedUsage}</div>` : ''}
                <div class="mt-2.5 flex flex-wrap gap-1">${lineBadgesHtml}</div>
                <div class="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                    <span class="text-xs font-bold text-slate-600">${primaryLine.brandName}</span>
                    <button type="button" onclick="navigateToCategory('${primaryLine.partnerName}', '${primaryLine.lineKey}', 'all', decodeURIComponent('${encodeURIComponent(rawName).replace(/'/g, '%27')}'))"
                            class="px-3 py-1 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-950 rounded-md font-bold text-xs inline-flex items-center gap-1 cursor-pointer">
                        <i class="fa-solid fa-circle-info text-blue-700" aria-hidden="true"></i>
                        <span>詳細資訊</span>
                    </button>
                </div>
            </article>`;
    });

    document.getElementById('dir-match-count').innerText = totalMatchCount;

    if (totalMatchCount === 0) {
        const hasMultipleTokens = tokens.length > 1;
        const emptySearchHtml = `
            <i class="fa-solid fa-filter-circle-xmark f-size-4xl mb-3 text-slate-400"></i>
            <p class="f-weight-bold f-size-base text-slate-800 mb-1">
                ${hasMultipleTokens ? `找不到同時符合「${tokens.join(' + ')}」的產品` : t.no_match_title}
            </p>
            <p class="f-size-sm text-slate-600 f-weight-normal mb-4">
                ${hasMultipleTokens ? '建議您嘗試減少關鍵字數量、改用更通用的詞彙，或點擊上方標籤移除特定關鍵字以擴大搜尋範圍。' : t.no_match_sub}
            </p>
            <div class="flex items-center justify-center gap-2">
                <button onclick="resetFilters()" class="px-4 py-2 bg-blue-950 text-white rounded-lg f-size-sm f-weight-bold hover:bg-blue-900 shadow transition-all">
                    ${t.btn_clear_filters}
                </button>
            </div>`;
        tbody.innerHTML = `<tr><td colspan="4" class="text-center py-12 text-slate-500">${emptySearchHtml}</td></tr>`;
        if (mobileCardsEl) {
            mobileCardsEl.innerHTML = `<div class="text-center py-10 px-4 text-slate-500">${emptySearchHtml}</div>`;
        }
        applyMobileViewMode();
        return;
    }

    tbody.innerHTML = groupedHTML;
    if (mobileCardsEl) {
        const partialBanner = (isPartial && totalMatchCount > 0)
            ? `<div class="bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-xl px-3 py-2 font-semibold">
                <i class="fa-solid fa-circle-info mr-1.5 text-amber-600"></i>
                找不到同時符合所有關鍵字的產品，以下為部分符合「${tokens.join('、')}」的推薦結果：
               </div>`
            : '';
        mobileCardsEl.innerHTML = partialBanner + mobileCardsHTML;
    }
    applyMobileViewMode();
}

function resetSearchInputFields() {
    if (typeof searchDebounceTimer !== 'undefined' && searchDebounceTimer) {
        clearTimeout(searchDebounceTimer);
        searchDebounceTimer = null;
    }
    AppState.searchQuery = '';
    document.querySelectorAll('.global-search-input').forEach(input => input.value = '');
    updateSearchLayout(false);
}

function resetFilters() {
    AppState.filters = {};
    resetSearchInputFields();
    updateSearchLayout(false);
    initFilters();
    renderProducts();
    updateHashRoute(false);
}

function switchPartner(partnerKey) {
    resetSearchInputFields();
    updateSearchLayout(false);
    AppState.partner = partnerKey;
    AppState.selectedProduct = null;
    AppState.expandedDetails = [];
    AppState.sortColumn = null;
    const configKey = partnerConfigMap[partnerKey] || 'mpi';
    const brandConfig = AppState.configs[configKey];
    AppState.productLine = '';
    AppState.expandedMenus = [];
    AppState.category = 'all';
    AppState.filters = {};
    switchTab('products', false, false);
    updatePartnerUI();
    updateUrlRoute(true);
}

function selectPartnerAndSwitch(partnerKey) {
    switchPartner(partnerKey);
}

function updatePartnerUI(onRenderComplete = null, preserveExpanded = false) {
    if (!preserveExpanded) {
        AppState.expandedDetails = [];
        AppState.selectedProduct = null;
    }
    const partner = AppState.partner;

    ['MPI', 'DorfKetal', 'Orion', 'Others'].forEach(p => {
        const btn = document.getElementById(`btn-partner-${p}`);
        if (!btn) return;
        btn.classList.remove('ring-4', 'ring-blue-400', 'scale-[1.02]', 'shadow-lg', 'opacity-50');
        if (p.toLowerCase() === (partner || '').toLowerCase() || partnerConfigMap[p] === partnerConfigMap[partner]) {
            btn.classList.add('ring-4', 'ring-blue-400', 'scale-[1.02]', 'shadow-lg');
        } else {
            btn.classList.add('opacity-50');
        }
    });

    const finderSection = document.getElementById('section-directory-finder');
    const comingSoon = document.getElementById('section-coming-soon');
    const configKey = partnerConfigMap[partner] || 'mpi';
    const brandConfig = AppState.configs[configKey];

    if (!AppState.searchQuery) {
        updateSearchLayout(false);
    }

    updateRatingLegend();
    updateCompareUI();

    if (brandConfig && brandConfig.files && brandConfig.files.length > 0) {
        comingSoon.classList.add('hidden');
        finderSection.classList.remove('hidden');

        ProductRepository.loadBrandData(partner).then(() => {
            const isLineInBrand = brandConfig.files.some(f => f.key === AppState.productLine);
            if (AppState.productLine && !isLineInBrand) {
                AppState.productLine = '';
            }

            renderDirectoryTree();
            initFilters();

            if (AppState.searchQuery) {
                renderGroupedSearchResults(AppState.searchQuery);
            } else if (!AppState.productLine) {
                renderBrandOverviewCards();
            } else {
                selectDirectoryNode(AppState.productLine, AppState.category || 'all', preserveExpanded);
            }

            if (typeof onRenderComplete === 'function') {
                onRenderComplete();
            }
        });
    } else {
        finderSection.classList.add('hidden');
        comingSoon.classList.remove('hidden');
    }
}

function renderDirectoryTree() {
    const treeMenu = document.getElementById('directory-tree-menu');
    const configKey = partnerConfigMap[AppState.partner] || 'mpi';
    const brandConfig = AppState.configs[configKey];
    if (!treeMenu || !brandConfig) return;


    // 更新步驟標題，清楚指出當前品牌
    const stepCatalog = document.getElementById('ui-step-catalog');
    if (stepCatalog) {
        const brandName = (configKey === 'others' && AppState.lang === 'zh') ? '其他特化材料' : (brandConfig.brandName || AppState.partner);
        stepCatalog.innerHTML = `<span class="flex items-center justify-center w-5 h-5 rounded bg-blue-100 text-blue-900 f-size-xs f-weight-bold">2</span> 應用與主要功能 <br>(${brandName})`;
    }

    const iconMap = {
        'ptfe': 'fa-leaf',
        'powder': 'fa-cubes',
        'industrial': 'fa-industry',
        'ink': 'fa-palette',
        'ink_impact': 'fa-stamp',
        'industrial_floor': 'fa-border-all',
        'leather': 'fa-shoe-prints',
        'wood': 'fa-tree',
        'automotive_polishes': 'fa-car',
        'tyzor': 'fa-vial',
        'px': 'fa-oil-can',
        'chain': 'fa-circle-nodes',
        'silane': 'fa-atom',
        'coating': 'fa-spray-can',
        'carbon_black': 'fa-gem',
        'coating_additive': 'fa-flask-vial',
        'matting_agent': 'fa-cloud',
        'cpo_adhesion_promoter': 'fa-link',
        'adhesion_promoter': 'fa-magnet',
        'maleic_acid_resin': 'fa-dna',
        'polyester_polyol': 'fa-flask',
        'modified_polyol': 'fa-vial-virus',
        'polyester_resin': 'fa-gem'
    };

    treeMenu.innerHTML = brandConfig.files.map(file => {
        const lineKey = file.key;
        const lineTitle = AppState.lang === 'zh' ? file.titleZh : file.titleEn;
        const cachedProducts = AppState.allProductsCache[lineKey] || [];

        const categorySet = new Set();
        cachedProducts.forEach(p => {
            const appData = getAppSpecificData(p, lineKey);
            const cats = appData.featured_categories || p.featured_categories;
            if (cats && Array.isArray(cats)) {
                cats.forEach(c => c && categorySet.add(c));
            }
        });

        const definedOrder = file.categoryMap ? Object.keys(file.categoryMap) : [];

        const sortedCategories = Array.from(categorySet).sort((a, b) => {
            const indexA = definedOrder.indexOf(a);
            const indexB = definedOrder.indexOf(b);

            if (indexA !== -1 && indexB !== -1) return indexA - indexB;
            if (indexA !== -1) return -1;
            if (indexB !== -1) return 1;
            return a.localeCompare(b, 'zh-TW');
        });

        const subCategoriesHTML = sortedCategories.map(subCat => {
            const count = cachedProducts.filter(p => ProductFilterEngine.matchCategory(p, subCat, configKey, lineKey)).length;
            return `
<button onclick="selectDirectoryNode('${lineKey}', '${subCat}')"
        data-line="${lineKey}" data-cat="${subCat}"
        title="${lineTitle} - ${subCat}"
        aria-label="${lineTitle} - ${subCat}"
        class="dir-node-btn w-full text-left pl-7 pr-2 py-1.5 rounded f-size-sm text-slate-700 f-weight-bold hover:bg-blue-50 hover:text-blue-900 flex justify-between items-center group">
    <span class="transform group-hover:translate-x-0.5">• ${subCat}</span>
    <span class="f-size-xs bg-slate-200 text-slate-800 px-1.5 py-0.5 rounded-full f-weight-bold">${count}</span>
</button>`;
        }).join('');

        const isExpanded = AppState.expandedMenus.includes(lineKey);

        return `
    <div class="mb-1 border-b border-gray-100 last:border-0 pb-1">
        <button onclick="handleMainDirectoryClick('${lineKey}')"
                id="node-${lineKey}-all"
                aria-expanded="${isExpanded ? 'true' : 'false'}"
                aria-controls="submenu-${lineKey}"
                title="${lineTitle}"
                aria-label="${lineTitle}"
                class="dir-node-btn w-full text-left px-2.5 py-2 rounded f-size-sm f-weight-bold text-slate-900 hover:bg-slate-100 flex items-center justify-between group cursor-pointer transition-colors">
            <div class="flex items-center gap-2 pointer-events-none">
                <i class="fa-solid ${iconMap[lineKey] || 'fa-folder'} text-slate-500 f-size-xs" aria-hidden="true"></i>
                <span>${lineTitle}</span>
            </div>
            <div onclick="event.stopPropagation(); toggleDirectorySubmenu('${lineKey}')"
                 title="${isExpanded ? '摺疊' : '展開'}"
                 class="text-slate-500 hover:text-blue-900 p-1 -m-1 rounded transition-transform duration-150 ${isExpanded ? 'rotate-180' : ''}" 
                 id="chevron-${lineKey}">
                <i class="fa-solid fa-chevron-down f-size-xs" aria-hidden="true"></i>
            </div>
        </button>
        <div id="submenu-${lineKey}" class="mt-0.5 space-y-0.5 border-l-2 border-slate-200 ml-3.5 ${isExpanded ? '' : 'hidden'}">
            ${subCategoriesHTML}
        </div>
    </div>`;
    }).join('');

    if (AppState.productLine) {
        updateNodeActiveStyles(AppState.productLine, AppState.category);
    }
    renderMobileCategoryPills();
    renderMobileDrawerTree();
}

function updateBreadcrumbPath() {
    const pathElem = document.getElementById('dir-current-path');
    if (!pathElem) return;

    const configKey = partnerConfigMap[AppState.partner] || 'mpi';
    const brandConfig = AppState.configs[configKey];

    let brandDisplayName = brandConfig?.brandName || AppState.partner;
    if (configKey === 'others' && AppState.lang === 'zh') {
        brandDisplayName = '其他特化材料';
    }
    const partnerSlug = (brandConfig?.slug || configKey || 'mpi').toLowerCase();

    if (!AppState.productLine) {
        pathElem.innerHTML = `
            <a href="/products/" class="text-slate-500 hover:text-blue-900 hover:underline transition-colors font-medium">產品</a>
            <i class="fa-solid fa-chevron-right f-size-xs mx-1 text-slate-400"></i>
            <span class="f-weight-bold text-blue-950">${brandDisplayName}</span>
        `;
        return;
    }

    const currentFile = brandConfig?.files?.find(f => f.key === AppState.productLine);
    const lineTitle = currentFile
        ? (AppState.lang === 'zh' ? currentFile.titleZh : currentFile.titleEn)
        : AppState.productLine;

    const catDisplay = (AppState.category && AppState.category !== 'all')
        ? AppState.category
        : uiText[AppState.lang].cat_all;

    const lineSlug = (AppState.productLine || '').toLowerCase();

    pathElem.innerHTML = `
        <a href="/products/" class="text-slate-500 hover:text-blue-900 hover:underline transition-colors font-medium">產品</a>
        <i class="fa-solid fa-chevron-right f-size-xs mx-1 text-slate-400"></i>
        <a href="/products/${partnerSlug}/" class="text-slate-600 hover:text-blue-900 hover:underline transition-colors font-semibold">${brandDisplayName}</a>
        <i class="fa-solid fa-chevron-right f-size-xs mx-1 text-slate-400"></i>
        <a href="/products/${partnerSlug}/${lineSlug}/" class="text-slate-700 hover:text-blue-900 hover:underline transition-colors font-semibold">${lineTitle}</a>
        <i class="fa-solid fa-chevron-right f-size-xs mx-1 text-slate-400"></i>
        <span class="f-weight-bold text-blue-950">${catDisplay}</span>
    `;
}

function renderBrandOverviewCards() {
    updateBreadcrumbPath();
    updateRatingLegend();
    updateProductLineNotice();

    const configKey = partnerConfigMap[AppState.partner] || 'mpi';
    const brandConfig = AppState.configs ? AppState.configs[configKey] : null;
    if (!brandConfig || !brandConfig.files) return;

    const partnerSlug = (brandConfig.slug || configKey || 'mpi').toLowerCase();
    const brandName = (configKey === 'others' && AppState.lang === 'zh')
        ? '其他特化材料'
        : (brandConfig.brandName || AppState.partner);

    let totalBrandProducts = 0;
    brandConfig.files.forEach(f => {
        totalBrandProducts += (AppState.allProductsCache[f.key] || []).length;
    });
    const matchCountEl = document.getElementById('dir-match-count');
    if (matchCountEl) matchCountEl.innerText = totalBrandProducts;

    const tableContainer = document.querySelector('.table-container');
    if (!tableContainer) return;
    tableContainer.classList.remove('hidden');
    const mobileCardsEl = document.getElementById('mobile-product-cards');
    if (mobileCardsEl) mobileCardsEl.innerHTML = '';
    const viewToggleEl = document.getElementById('mobile-view-toggle');
    if (viewToggleEl) viewToggleEl.classList.add('hidden');
    const scrollHintEl = document.getElementById('mobile-table-scroll-hint');
    if (scrollHintEl) scrollHintEl.classList.add('hidden');
    const tableEl = tableContainer.querySelector('table');
    if (tableEl) tableEl.classList.add('hidden');

    let overviewEl = document.getElementById('brand-overview-cards');
    if (!overviewEl) {
        overviewEl = document.createElement('div');
        overviewEl.id = 'brand-overview-cards';
        tableContainer.appendChild(overviewEl);
    }

    const iconMap = {
        'ptfe': 'fa-leaf', 'powder': 'fa-cubes', 'industrial': 'fa-industry',
        'ink': 'fa-palette', 'ink_impact': 'fa-stamp', 'industrial_floor': 'fa-border-all',
        'leather': 'fa-shoe-prints', 'wood': 'fa-tree', 'automotive_polishes': 'fa-car',
        'tyzor': 'fa-vial', 'px': 'fa-oil-can', 'chain': 'fa-circle-nodes',
        'silane': 'fa-atom', 'coating': 'fa-spray-can', 'carbon_black': 'fa-gem',
        'coating_additive': 'fa-flask-vial', 'matting_agent': 'fa-cloud',
        'cpo_adhesion_promoter': 'fa-link', 'adhesion_promoter': 'fa-magnet',
        'maleic_acid_resin': 'fa-dna', 'polyester_resin': 'fa-gem'
    };

    const cardsHtml = brandConfig.files.map(file => {
        const count = (AppState.allProductsCache[file.key] || []).length;
        const title = AppState.lang === 'zh' ? file.titleZh : file.titleEn;
        const sub = AppState.lang === 'zh' ? (file.titleEn || '') : (file.titleZh || '');
        return `
            <a href="products/${partnerSlug}/${file.key}/"
               onclick="if(event.button===0&&!event.ctrlKey&&!event.metaKey){event.preventDefault();selectDirectoryNode('${file.key}','all');}"
               class="group bg-white rounded-xl border border-slate-200 hover:border-blue-500 p-4 shadow-2xs hover:shadow-md transition-all flex flex-col justify-between no-underline">
                <div>
                    <div class="flex items-center justify-between gap-2 mb-2.5">
                        <span class="w-8 h-8 rounded-lg bg-blue-50 text-blue-900 flex items-center justify-center text-sm">
                            <i class="fa-solid ${iconMap[file.key] || 'fa-folder'}"></i>
                        </span>
                        <span class="text-xs font-bold bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full">${count} 項產品</span>
                    </div>
                    <h4 class="text-base font-extrabold text-slate-900 group-hover:text-blue-800 leading-snug">${title}</h4>
                    ${sub ? `<p class="text-xs text-slate-500 mt-0.5">${sub}</p>` : ''}
                </div>
                <div class="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs font-bold text-blue-800">
                    <span>展開此分類產品表</span>
                    <i class="fa-solid fa-arrow-right group-hover:translate-x-1 transition-transform"></i>
                </div>
            </a>`;
    }).join('');

    overviewEl.className = 'p-4 sm:p-5 bg-slate-50/70 space-y-4';
    overviewEl.innerHTML = `
        <div class="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
                <h3 class="text-base sm:text-lg font-extrabold text-slate-900">${brandName} — 請選擇產品分類</h3>
                <p class="text-xs sm:text-sm text-slate-500 mt-0.5">點擊下方任一分類卡片（或左側目錄），即可展開該分類的詳細規格與物性參數表。</p>
            </div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            ${cardsHtml}
        </div>`;
}

function updateProductLineNotice() {
    let banner = document.getElementById('polyester-resin-benchmark-banner');
    const isPolyesterResin = (AppState.partner === 'Others' && AppState.productLine === 'polyester_resin');
    const isSearching = !!(AppState.searchQuery && AppState.searchQuery.trim() !== '');

    if (isPolyesterResin && !isSearching) {
        if (!banner) {
            const tableContainer = document.querySelector('.table-container');
            if (tableContainer) {
                const bannerHtml = `
                    <div id="polyester-resin-benchmark-banner"
                        class="mb-5 rounded-xl border border-blue-200 bg-gradient-to-r from-blue-50/80 via-slate-50 to-indigo-50/60 p-4 sm:p-5 shadow-xs">
                        <div class="space-y-1.5">
                            <h4 class="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                                歐系高階聚酯樹脂 / 結晶多元醇 同級替代與配方評估
                            </h4>
                            <p class="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-4xl">
                                本公司針對業界歐系同級聚酯樹脂（<strong>DYNAPOL®</strong>）與（<strong>DYNACOLL®</strong>），提供物性平行比對、相容性評估與高品質替代方案。為保護客戶配方機密，完整比較清單不對外公開，歡迎<a
                                    href="/contact/?mode=detailed"
                                    class="text-blue-900 font-bold hover:underline">聯繫業務</a>索取一對一型號建議與測試樣品。
                            </p>
                            <div class="text-[11px] text-slate-400 mt-1">
                                * DYNAPOL® 與 DYNACOLL® 為 Evonik 註冊商標，文中所述型號僅用於同級性能對照參考。
                            </div>
                        </div>
                    </div>`;
                tableContainer.insertAdjacentHTML('beforebegin', bannerHtml);
            }
        } else {
            banner.classList.remove('hidden');
        }
    } else {
        if (banner) {
            banner.classList.add('hidden');
        }
    }
}

function renderProducts() {
    updateRatingLegend();
    updateProductLineNotice();
    const currentPartnerKey = partnerConfigMap[AppState.partner] || 'mpi';
    const tbody = document.getElementById('directory-matrix-body');
    const thead = document.querySelector('table thead');
    const t = uiText[AppState.lang];

    if (!AppState.productLine) {
        renderBrandOverviewCards();
        return;
    }

    const overviewEl = document.getElementById('brand-overview-cards');
    if (overviewEl) overviewEl.remove();
    const tableEl = document.querySelector('.table-container table');
    if (tableEl) tableEl.classList.remove('hidden');

    updateBreadcrumbPath();

    let allProducts = AppState.allProductsCache[AppState.productLine] || [];
    let filtered = ProductFilterEngine.filter(allProducts, {
        partner: AppState.partner,
        category: AppState.category,
        searchQuery: AppState.searchQuery,
        filters: AppState.filters
    });

    const activeFields = DynamicTableRenderer.getActiveFields(currentPartnerKey, filtered);

    if (AppState.sortColumn) {
        const columns = activeFields.columns || (Array.isArray(activeFields) ? activeFields : []);
        const colDef = columns.find(c => (c.propKey && c.propKey === AppState.sortColumn) || (c.id && c.id === AppState.sortColumn));
        filtered.sort((a, b) => {
            let valA, valB;
            if (colDef && typeof colDef.getValue === 'function') {
                valA = colDef.getValue(a);
                valB = colDef.getValue(b);
            } else {
                valA = a[AppState.sortColumn] !== undefined ? a[AppState.sortColumn] : a.typical_properties?.[AppState.sortColumn];
                valB = b[AppState.sortColumn] !== undefined ? b[AppState.sortColumn] : b.typical_properties?.[AppState.sortColumn];
            }
            return compareSortValues(valA, valB, AppState.sortOrder);
        });
    } else if (AppState.searchQuery) {
        const tokens = SearchEngine.parseTokens(AppState.searchQuery);
        if (tokens.length > 0) {
            filtered.sort((a, b) => {
                const scoreA = SearchEngine.scoreProduct(a, tokens, AppState.productLine, currentPartnerKey);
                const scoreB = SearchEngine.scoreProduct(b, tokens, AppState.productLine, currentPartnerKey);
                return scoreB - scoreA;
            });
        }
    }

    document.getElementById('dir-match-count').innerText = filtered.length;

    if (thead) thead.innerHTML = DynamicTableRenderer.getHeaderHTML(activeFields);

    const colCount = activeFields.columns ? activeFields.columns.length : activeFields.length;
    const mobileCardsEl = document.getElementById('mobile-product-cards');
    const viewToggleEl = document.getElementById('mobile-view-toggle');
    if (viewToggleEl) viewToggleEl.classList.remove('hidden');

    if (filtered.length === 0) {
        const emptyHtml = `
            <i class="fa-solid fa-filter-circle-xmark f-size-3xl mb-2 text-slate-400"></i>
            <p class="f-weight-bold f-size-base text-slate-800 mb-0.5">${t.no_match_title}</p>
            <p class="f-size-sm text-slate-600 f-weight-normal mb-3">${t.no_match_sub}</p>
            <button onclick="resetFilters()" class="px-3.5 py-1.5 bg-blue-100 text-blue-950 rounded-lg f-size-sm f-weight-bold hover:bg-blue-200 border border-blue-200">
                ${t.btn_clear_filters}
            </button>`;
        tbody.innerHTML = `<tr><td colspan="${colCount}" class="text-center py-10 text-slate-500">${emptyHtml}</td></tr>`;
        if (mobileCardsEl) {
            mobileCardsEl.innerHTML = `<div class="text-center py-10 px-4 text-slate-500">${emptyHtml}</div>`;
        }
        applyMobileViewMode();
        return;
    }

    tbody.innerHTML = filtered.map((p, idx) => DynamicTableRenderer.getRowHTML(p, idx, activeFields, currentPartnerKey)).join('');
    if (mobileCardsEl && typeof DynamicTableRenderer.getMobileCardHTML === 'function') {
        mobileCardsEl.innerHTML = filtered.map((p, idx) => DynamicTableRenderer.getMobileCardHTML(p, idx, activeFields, currentPartnerKey)).join('');
    }
    applyMobileViewMode();
    if (typeof initProductImpressionObserver === 'function') {
        setTimeout(initProductImpressionObserver, 100);
    }
}

function toggleProductDetail(index, productName) {
    const currentPartnerKey = partnerConfigMap[AppState.partner] || 'mpi';
    if (currentPartnerKey !== 'mpi') return;

    const detailRow = document.getElementById(`detail-${index}`);
    const arrowIcon = document.getElementById(`arrow-${index}`);
    const parentRow = detailRow ? detailRow.previousElementSibling : null;

    if (!detailRow) return;

    if (detailRow.classList.contains('hidden')) {
        detailRow.classList.remove('hidden');
        if (arrowIcon) arrowIcon.classList.add('rotate-90', 'text-blue-900');
        if (parentRow) parentRow.classList.add('row-expanded');
        if (!AppState.expandedDetails.includes(productName)) AppState.expandedDetails.push(productName);
        AppState.selectedProduct = productName;
        if (window.ATTechAttribution && productName) {
            window.ATTechAttribution.trackEvent('view_item', productName);
        }
        // 先更新 URL 與 document.title，再補送 page_view / view_item，確保分析工具取得正確的產品網址與標題
        if (typeof updateHashRoute === 'function') updateHashRoute(false);
        if (typeof gtag === 'function' && productName) {
            const itemPayload = {
                item_id: productName,
                item_name: productName,
                item_brand: AppState.partner || 'MPI',
                item_category: AppState.productLine || ''
            };
            gtag('event', 'select_item', {
                item_list_id: AppState.productLine || '',
                item_list_name: AppState.category || '',
                items: [itemPayload],
                product_name: productName,
                product_brand: AppState.partner || 'MPI',
                product_category: AppState.productLine || ''
            });
            gtag('event', 'view_item', {
                currency: 'TWD',
                value: 0,
                items: [itemPayload],
                product_name: productName,
                product_brand: AppState.partner || 'MPI',
                product_category: AppState.productLine || ''
            });
            gtag('event', 'page_view', {
                page_location: window.location.href,
                page_path: window.location.pathname + window.location.search,
                page_title: document.title
            });
        }
        if (window.posthog && typeof window.posthog.capture === 'function') {
            window.posthog.capture('$pageview', {
                $current_url: window.location.href
            });
        }
    } else {
        detailRow.classList.add('hidden');
        if (arrowIcon) arrowIcon.classList.remove('rotate-90', 'text-blue-900');
        if (parentRow) parentRow.classList.remove('row-expanded');
        AppState.expandedDetails = AppState.expandedDetails.filter(name => name !== productName);
        if (AppState.selectedProduct === productName) {
            AppState.selectedProduct = null;
            if (typeof updateHashRoute === 'function') updateHashRoute(false);
        }
    }
}

function initFilters() {
    const filterSection = document.getElementById('performance-filter-section');
    const checkboxContainer = document.getElementById('performance-checkboxes');
    if (!checkboxContainer) return;
    checkboxContainer.innerHTML = '';

    const currentPartnerKey = partnerConfigMap[AppState.partner] || 'mpi';

    if (currentPartnerKey !== 'mpi') {
        if (filterSection) filterSection.classList.add('hidden');
        return;
    } else {
        if (filterSection) filterSection.classList.remove('hidden');
    }

    Object.entries(featureConfig[AppState.lang]).forEach(([key, label]) => {
        const isChecked = AppState.filters[key] === true;
        const checkboxItem = document.createElement('label');
        checkboxItem.className = `cursor-pointer inline-flex items-center gap-1 px-3 py-1 rounded-lg f-size-xs f-weight-bold border select-none ${isChecked
            ? 'bg-blue-950 text-white border-blue-950 shadow-sm'
            : 'bg-white text-slate-800 border-slate-300 hover:border-blue-400 hover:bg-blue-50'
            }`;
        checkboxItem.innerHTML = `
    <input type="checkbox" value="${key}" ${isChecked ? 'checked' : ''} onchange="toggleFilterCheckbox('${key}', this.checked)" class="sr-only" aria-label="${label}">
    <span>${label}</span>`;
        checkboxContainer.appendChild(checkboxItem);
    });
}

function toggleFilterCheckbox(key, isChecked) {
    if (isChecked) AppState.filters[key] = true;
    else delete AppState.filters[key];
    initFilters();
    renderProducts();
}

function selectDirectoryNode(lineKey, categoryKey = 'all', preserveExpanded = false) {
    if (!preserveExpanded) {
        AppState.expandedDetails = [];
        AppState.selectedProduct = null;
    }
    if (lineKey !== AppState.productLine) {
        AppState.sortColumn = null;
    }
    AppState.productLine = lineKey;
    AppState.category = categoryKey;
    if (lineKey && !AppState.expandedMenus.includes(lineKey)) {
        AppState.expandedMenus.push(lineKey);
    }
    resetSearchInputFields();
    renderDirectoryTree();
    renderProducts();
    updateUrlRoute(!preserveExpanded);

    if (window.innerWidth < 1024) {
        const menu = document.getElementById('directory-tree-menu');
        const chevron = document.getElementById('mobile-sidebar-chevron');
        const toggleText = document.getElementById('mobile-sidebar-toggle-text');
        if (categoryKey !== 'all') {
            if (menu && !menu.classList.contains('hidden')) {
                menu.classList.add('hidden');
                if (chevron) chevron.classList.remove('rotate-180');
            }
        }
        if (toggleText) {
            const configKey = partnerConfigMap[AppState.partner] || 'mpi';
            const brandConfig = AppState.configs[configKey];
            const currentFile = brandConfig?.files?.find(f => f.key === lineKey);
            const lineTitle = currentFile ? (AppState.lang === 'zh' ? currentFile.titleZh : currentFile.titleEn) : lineKey;
            toggleText.innerText = `切換目錄 (${lineTitle})`;
        }
    }
}

function toggleDirectorySubmenu(lineKey) {
    const isExpanded = AppState.expandedMenus.includes(lineKey);
    const submenu = document.getElementById(`submenu-${lineKey}`);
    const chevron = document.getElementById(`chevron-${lineKey}`);
    const btn = document.getElementById(`node-${lineKey}-all`);

    if (isExpanded) {
        AppState.expandedMenus = AppState.expandedMenus.filter(k => k !== lineKey);
        if (submenu) submenu.classList.add('hidden');
        if (chevron) chevron.classList.remove('rotate-180');
        if (btn) btn.setAttribute('aria-expanded', 'false');
    } else {
        if (!AppState.expandedMenus.includes(lineKey)) {
            AppState.expandedMenus.push(lineKey);
        }
        if (submenu) submenu.classList.remove('hidden');
        if (chevron) chevron.classList.add('rotate-180');
        if (btn) btn.setAttribute('aria-expanded', 'true');
    }
}

function handleMainDirectoryClick(lineKey) {
    if (AppState.productLine === lineKey) {
        toggleDirectorySubmenu(lineKey);
    } else {
        if (!AppState.expandedMenus.includes(lineKey)) {
            AppState.expandedMenus.push(lineKey);
        }
        selectDirectoryNode(lineKey, 'all', true);
    }
}

function updateNodeActiveStyles(lineKey, categoryKey) {
    document.querySelectorAll('.dir-node-btn').forEach(btn => {
        btn.classList.remove('dir-node-active', 'bg-blue-100', 'text-blue-950', 'f-weight-bold');
    });

    const activeBtns = document.querySelectorAll(`button[data-line="${lineKey}"][data-cat="${categoryKey}"]`);
    if (activeBtns.length > 0) {
        activeBtns.forEach(activeBtn => activeBtn.classList.add('dir-node-active'));
    } else {
        const parentBtn = document.getElementById(`node-${lineKey}-all`);
        if (parentBtn) {
            parentBtn.classList.add('dir-node-active');
        }
    }
}

let currentMobileViewMode = 'card';

function setMobileViewMode(mode) {
    currentMobileViewMode = mode === 'table' ? 'table' : 'card';
    applyMobileViewMode();
}

function applyMobileViewMode() {
    const cardsEl = document.getElementById('mobile-product-cards');
    const tableContainer = document.querySelector('.table-container');
    const btnCard = document.getElementById('btn-mobile-view-card');
    const btnTable = document.getElementById('btn-mobile-view-table');
    const scrollHint = document.getElementById('mobile-table-scroll-hint');

    const isTable = currentMobileViewMode === 'table';
    if (cardsEl) {
        cardsEl.classList.toggle('hidden', isTable);
    }
    if (tableContainer && AppState.productLine) {
        tableContainer.classList.toggle('hidden', !isTable);
        tableContainer.classList.add('md:block');
    }
    if (scrollHint) {
        scrollHint.classList.toggle('hidden', !isTable);
        scrollHint.classList.toggle('flex', isTable);
        scrollHint.classList.add('md:hidden');
    }
    if (btnCard && btnTable) {
        if (isTable) {
            btnTable.className = 'px-2.5 py-1 rounded-md bg-white text-blue-950 shadow-2xs transition-all cursor-pointer';
            btnCard.className = 'px-2.5 py-1 rounded-md text-slate-600 hover:text-slate-900 transition-all cursor-pointer';
        } else {
            btnCard.className = 'px-2.5 py-1 rounded-md bg-white text-blue-950 shadow-2xs transition-all cursor-pointer';
            btnTable.className = 'px-2.5 py-1 rounded-md text-slate-600 hover:text-slate-900 transition-all cursor-pointer';
        }
    }
}

function toggleMobileCardDetail(index, productName) {
    const detailEl = document.getElementById(`mobile-detail-${index}`);
    const arrowEl = document.getElementById(`mobile-arrow-${index}`);
    if (!detailEl) return;
    const willShow = detailEl.classList.contains('hidden');
    detailEl.classList.toggle('hidden', !willShow);
    if (arrowEl) {
        arrowEl.classList.toggle('rotate-180', willShow);
    }
    if (willShow) {
        if (!AppState.expandedDetails.includes(productName)) AppState.expandedDetails.push(productName);
        AppState.selectedProduct = productName;
    } else {
        AppState.expandedDetails = AppState.expandedDetails.filter(n => n !== productName);
    }
}

function openMobileCategoryDrawer() {
    const drawer = document.getElementById('mobile-category-drawer');
    if (drawer) {
        drawer.classList.remove('hidden');
        document.body.style.overflow = 'hidden';
    }
}

function closeMobileCategoryDrawer() {
    const drawer = document.getElementById('mobile-category-drawer');
    if (drawer) {
        drawer.classList.add('hidden');
        document.body.style.overflow = '';
    }
}

function renderMobileCategoryPills() {
    const pillsEl = document.getElementById('mobile-category-pills');
    const configKey = partnerConfigMap[AppState.partner] || 'mpi';
    const brandConfig = AppState.configs ? AppState.configs[configKey] : null;
    if (!pillsEl || !brandConfig || !brandConfig.files) return;

    if (!AppState.productLine) {
        pillsEl.innerHTML = brandConfig.files.map(file => {
            const title = AppState.lang === 'zh' ? file.titleZh : file.titleEn;
            const safeLine = file.key.replace(/'/g, "\\'");
            return `<button type="button" onclick="selectDirectoryNode('${safeLine}', 'all')"
                class="shrink-0 px-3 py-1.5 rounded-full text-xs font-bold bg-white border border-slate-200 text-slate-700 hover:border-blue-400 hover:text-blue-950 shadow-2xs transition-all cursor-pointer whitespace-nowrap">${title}</button>`;
        }).join('');
        return;
    }

    const activeFile = brandConfig.files.find(f => f.key === AppState.productLine);
    const cachedProducts = AppState.allProductsCache[AppState.productLine] || [];
    const categorySet = new Set();
    cachedProducts.forEach(p => {
        const appData = getAppSpecificData(p, AppState.productLine);
        const cats = appData.featured_categories || p.featured_categories;
        if (Array.isArray(cats)) cats.forEach(c => c && categorySet.add(c));
    });

    const definedOrder = activeFile?.categoryMap ? Object.keys(activeFile.categoryMap) : [];
    const sortedCategories = Array.from(categorySet).sort((a, b) => {
        const idxA = definedOrder.indexOf(a);
        const idxB = definedOrder.indexOf(b);
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        return a.localeCompare(b, 'zh-TW');
    });

    const safeLine = AppState.productLine.replace(/'/g, "\\'");
    const isAllActive = !AppState.category || AppState.category === 'all';
    const allLabel = uiText[AppState.lang]?.cat_all || '全部產品';
    const pills = [
        `<button type="button" onclick="selectDirectoryNode('${safeLine}', 'all')"
            class="shrink-0 px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${isAllActive ? 'bg-blue-950 text-white shadow-xs' : 'bg-white border border-slate-200 text-slate-700'}">${allLabel}</button>`
    ];

    sortedCategories.forEach(cat => {
        const isActive = AppState.category === cat;
        const safeCat = cat.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        pills.push(`<button type="button" onclick="selectDirectoryNode('${safeLine}', '${safeCat}')"
            class="shrink-0 px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${isActive ? 'bg-blue-950 text-white shadow-xs' : 'bg-white border border-slate-200 text-slate-700'}">${cat}</button>`);
    });

    pillsEl.innerHTML = pills.join('');
}

function renderMobileDrawerTree() {
    const drawerMenu = document.getElementById('mobile-drawer-tree-menu');
    const drawerTitle = document.getElementById('mobile-drawer-title');
    const configKey = partnerConfigMap[AppState.partner] || 'mpi';
    const brandConfig = AppState.configs ? AppState.configs[configKey] : null;
    if (!drawerMenu || !brandConfig || !brandConfig.files) return;

    const brandName = (configKey === 'others' && AppState.lang === 'zh') ? '其他特化材料' : (brandConfig.brandName || AppState.partner);
    if (drawerTitle) {
        drawerTitle.innerHTML = `<i class="fa-solid fa-folder-tree text-blue-700" aria-hidden="true"></i><span>${brandName} — 產品線與分類</span>`;
    }

    drawerMenu.innerHTML = brandConfig.files.map(file => {
        const lineKey = file.key;
        const lineTitle = AppState.lang === 'zh' ? file.titleZh : file.titleEn;
        const cachedProducts = AppState.allProductsCache[lineKey] || [];
        const categorySet = new Set();
        cachedProducts.forEach(p => {
            const appData = getAppSpecificData(p, lineKey);
            const cats = appData.featured_categories || p.featured_categories;
            if (Array.isArray(cats)) cats.forEach(c => c && categorySet.add(c));
        });
        const definedOrder = file.categoryMap ? Object.keys(file.categoryMap) : [];
        const sortedCategories = Array.from(categorySet).sort((a, b) => {
            const idxA = definedOrder.indexOf(a);
            const idxB = definedOrder.indexOf(b);
            if (idxA !== -1 && idxB !== -1) return idxA - idxB;
            if (idxA !== -1) return -1;
            if (idxB !== -1) return 1;
            return a.localeCompare(b, 'zh-TW');
        });

        const isLineActive = AppState.productLine === lineKey && (!AppState.category || AppState.category === 'all');
        const safeLine = lineKey.replace(/'/g, "\\'");

        const subHtml = sortedCategories.map(cat => {
            const count = cachedProducts.filter(p => ProductFilterEngine.matchCategory(p, cat, configKey, lineKey)).length;
            const isCatActive = AppState.productLine === lineKey && AppState.category === cat;
            const safeCat = cat.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            return `<button type="button" onclick="selectDirectoryNode('${safeLine}', '${safeCat}'); closeMobileCategoryDrawer();"
                class="w-full text-left pl-6 pr-3 py-2 rounded-lg text-sm flex items-center justify-between cursor-pointer ${isCatActive ? 'bg-blue-50 text-blue-950 font-extrabold' : 'text-slate-700 font-semibold hover:bg-slate-50'}">
                <span>• ${cat}</span>
                <span class="text-xs px-2 py-0.5 rounded-full ${isCatActive ? 'bg-blue-200 text-blue-950' : 'bg-slate-100 text-slate-700'} font-bold">${count}</span>
            </button>`;
        }).join('');

        return `
        <div class="border-b border-slate-100 last:border-0 pb-2 mb-2">
            <button type="button" onclick="selectDirectoryNode('${safeLine}', 'all'); closeMobileCategoryDrawer();"
                class="w-full text-left px-3 py-2 rounded-lg text-sm font-extrabold flex items-center justify-between cursor-pointer ${isLineActive ? 'bg-blue-950 text-white' : 'text-slate-900 bg-slate-50 hover:bg-slate-100'}">
                <span>${lineTitle}</span>
                <span class="text-xs px-2 py-0.5 rounded-full ${isLineActive ? 'bg-white/20 text-white' : 'bg-white text-slate-700 border border-slate-200'} font-bold">${cachedProducts.length}</span>
            </button>
            ${subHtml ? `<div class="mt-1 space-y-0.5">${subHtml}</div>` : ''}
        </div>`;
    }).join('');
}

// DOM Ready & Bootstrap
document.addEventListener("DOMContentLoaded", () => {
    const yearEl = document.getElementById('year');
    if (yearEl) yearEl.innerText = new Date().getFullYear();

    const matrixBody = document.getElementById('directory-matrix-body');
    if (matrixBody) {
        matrixBody.addEventListener('click', (e) => {
            const targetBtn = e.target.closest('button[data-action]');
            if (targetBtn) {
                e.stopPropagation();
                if (targetBtn.dataset.action === 'toggle-compare') {
                    toggleCompareProduct(targetBtn.dataset.product, targetBtn.dataset.partner, targetBtn.dataset.line);
                    return;
                }
                if (targetBtn.dataset.action === 'request-sample') {
                    requestProductSample(targetBtn.dataset.product);
                    return;
                }
                openModal(targetBtn.dataset.product, targetBtn.dataset.action);
                return;
            }

            // 如果點擊的是超連結 <a> (例如點擊產品名稱要跳轉至產品獨立頁面)，不觸發折疊展開
            if (e.target.closest('a')) {
                return;
            }

            const row = e.target.closest('tr[data-product-name]');
            if (row) {
                toggleProductDetail(row.dataset.index, row.dataset.productName);
            }
        });
    }

    const mobileCardsEl = document.getElementById('mobile-product-cards');
    if (mobileCardsEl) {
        mobileCardsEl.addEventListener('click', (e) => {
            const targetBtn = e.target.closest('button[data-action]');
            if (targetBtn) {
                e.stopPropagation();
                if (targetBtn.dataset.action === 'toggle-compare') {
                    toggleCompareProduct(targetBtn.dataset.product, targetBtn.dataset.partner, targetBtn.dataset.line);
                    return;
                }
                if (targetBtn.dataset.action === 'request-sample') {
                    requestProductSample(targetBtn.dataset.product);
                    return;
                }
                openModal(targetBtn.dataset.product, targetBtn.dataset.action);
            }
        });
    }

    fetch(resolveAssetUrl('config.json'))
        .then(res => res.ok ? res.json() : AppState.configs)
        .then(async (configData) => {
            AppState.configs = configData;
            try {
                await loadAllBrandsData();
            } catch (e) {
                console.error("預先載入品牌資料失敗:", e);
            }
            parseUrlRoute();
            prewarmBackendServer();
        })
        .catch(async (err) => {
            console.error("載入 config.json 失敗:", err);
            try {
                await loadAllBrandsData();
            } catch (e) {
                console.error("預先載入品牌資料失敗:", e);
            }
            parseUrlRoute();
            prewarmBackendServer();
        });
});
