class OpenGrid {
    loadMoreDataFunction = null;
    canLoadMoreData = true;
    isLoadingMoreData = false;
    loadedAtGridHeight = []

    constructor(className, data, gridHeight, setup = {}, loadMoreDataFunction = null) {
        this.className = className;
        this.sortState = { column: null, direction: null };
        this.gridData = [];
        this.headerData = [];
        this.gridRowPxSize = 35;
        this.gridRowPxVisibleArea = gridHeight;
        this.gridSelectedObject = {};
        this.contextMenuItems = setup.contextMenuOptions;
        this.contextMenuTitle = setup.contextMenuTitle;
        this.loadMoreDataFunction = loadMoreDataFunction;
        this.columnFilters = {}; // Store active filters for each column
        this.filteredData = null; // Store filtered data separately

        // Dynamic row height configuration. rowPadding represents the total
        // vertical padding (top + bottom) inside a cell; it must match the CSS
        // cell padding or rows will have inconsistent top/bottom gaps.
        this.dynamicRowHeight = setup.dynamicRowHeight === true;
        this.rowPadding = typeof setup.rowPadding === 'number' ? setup.rowPadding : 20;
        this.lineHeightMultiplier = typeof setup.lineHeightMultiplier === 'number' ? setup.lineHeightMultiplier : 1.5;
        this.totalHeight = 0;
        this._rowHeightCache = new Map();
        this._measureCanvas = null;
        this._measureCtx = null;

        this.rootElement = OpenGrid.findContainer(className);
        this.rootElement.gridInstance = this;
        this.rootElement.classList.add('opengridjs-grid');

        if (typeof data === 'function') {
            data().then(fetchedData => {
                this.originalData = JSON.parse(JSON.stringify(fetchedData));
                if(fetchedData.length > 0) {
                    this.gridColumnNames = Object.keys(fetchedData[0]).map(key => ({headerName: key, field: key}));
                }
                this.initGrid();
                // Header must be generated before processData so that
                // calculateRowHeights can see the column list and real widths.
                this.generateGridHeader(setup);
                this.processData(fetchedData);
                this.generateGridRows();
                this.addEventListeners(setup);

                // Calculate content-based minimum widths and auto-resize after initial render
                setTimeout(() => {
                    this.updateColumnWidths();
                    this.autoResizeColumns();
                    // For dynamic rows, re-measure once more against the now-
                    // settled layout even if no column is auto-resizable.
                    if (this.dynamicRowHeight) {
                        this.invalidateRowHeightCache();
                        this.rerender();
                    }
                }, 0);
            });
        } else {
            this.originalData = JSON.parse(JSON.stringify(data));
            if(data.length > 0){
                this.gridColumnNames = Object.keys(data[0]).map(key => ({headerName: key, field: key}));
            }
            this.initGrid();
            // Header must be generated before processData so that
            // calculateRowHeights can see the column list and real widths.
            this.generateGridHeader(setup);
            this.processData(data);
            this.generateGridRows();
            this.addEventListeners(setup);

            // Calculate content-based minimum widths and auto-resize after initial render
            setTimeout(() => {
                this.updateColumnWidths();
                this.autoResizeColumns();
                // For dynamic rows, re-measure once more against the now-
                // settled layout even if no column is auto-resizable.
                if (this.dynamicRowHeight) {
                    this.invalidateRowHeightCache();
                    this.rerender();
                }
            }, 0);
        }
    }

    debounce(func, delay) {
        let inDebounce;
        return function() {
            const context = this;
            const args = arguments;
            clearTimeout(inDebounce);
            inDebounce = setTimeout(() => func.apply(context, args), delay);
        };
    }

    generateGUID() {
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
            const r = Math.random() * 16 | 0;
            const v = c === 'x' ? r : (r & 0x3 | 0x8);
            return v.toString(16);
        });
    }

    initGrid() {
        this.rootElement.classList.add("opengridjs-grid-container");
        if (this.dynamicRowHeight) {
            this.rootElement.classList.add("opengridjs-dynamic-row-height");
        }
        this.rootElement.innerHTML = `
        <div class='opengridjs-grid-additional'></div>
        <div class='opengridjs-grid-header'></div>
        <div class='opengridjs-grid-rows-container'></div>`;
    }

    _getMeasureContext() {
        if (this._measureCtx) return this._measureCtx;
        try {
            this._measureCanvas = document.createElement('canvas');
            const ctx = this._measureCanvas.getContext('2d');
            if (ctx) {
                this._measureCtx = ctx;
                return ctx;
            }
        } catch (e) {
            // jsdom/test environments may not support canvas
        }
        return null;
    }

    processData(data) {
        this.gridData = data.map((dataItem) => {
            if (dataItem.id === undefined || dataItem.id === null || dataItem.id === '') {
                dataItem.id = this.generateGUID();
            }
            return {
                data: dataItem,
                position: 0,
                height: this.gridRowPxSize,
                isRendered: false
            };
        });
        this.sortData();
        this.calculateRowHeights();
        this.buildPositionsArray();
        this.createContextMenu(this.contextMenuItems);
    }

    generateGridHeader(setup, headerDataOverride) {
        const gridHeader = this.rootElement.querySelector(".opengridjs-grid-header");
        gridHeader.setAttribute("data-pos", gridHeader.offsetTop);

        if(!headerDataOverride) {
            const headers = setup.columnHeaderNames == null
                ? (this.gridColumnNames || []).map(columnNames => columnNames.headerName)
                : setup.columnHeaderNames.map(headerName => headerName.columnName);

            const headerData = [];

            const gridItemWidth = 100 / headers.length;
            const gridItemWidthStyle = `width:${gridItemWidth}%`;

            if(setup.columnHeaderNames == null){
                for(let i = 0; i < headers.length; i++){
                    headerData.push({
                        data: headers[i],
                        headerName: headers[i],
                        width: gridItemWidthStyle });
                }
            } else {
                for(let i = 0; i < setup.columnHeaderNames.length; i++){
                    headerData.push({
                        data: setup.columnHeaderNames[i].columnName,
                        headerName: setup.columnHeaderNames[i].columnNameDisplay ?? setup.columnHeaderNames[i].columnName,
                        width: setup.columnHeaderNames[i].columnWidth ? `min-width:${setup.columnHeaderNames[i].columnWidth}` : gridItemWidthStyle,
                        format: setup.columnHeaderNames[i].format,
                        autoresize: setup.columnHeaderNames[i].autoresize !== false,
                    });
                }
            }
            this.headerData = headerData;
        }

        gridHeader.innerHTML = this.headerData.map(header => {
            if (!header || !header.width) {
                console.warn('Invalid header data:', header);
                return '';
            }
            const headerStyle = this.getColumnStyle(header);
            return `<div class='opengridjs-grid-header-item' draggable="true" data-header='${header.data}' style='${headerStyle}'>
                <span class='opengridjs-header-text'>${header.headerName}</span>
                <span class='opengridjs-header-actions'>
                    <span class='opengridjs-filter-button' data-column='${header.data}' title='Filter'>▼</span>
                    <span class='opengridjs-sort-indicator'></span>
                </span>
                <span class='opengridjs-resize-handle'></span>
            </div>`;
        }).filter(html => html !== '').join('');

        const headerItems = Array.from(gridHeader.getElementsByClassName('opengridjs-grid-header-item'));
        var headerOrder = 0;
        headerItems.forEach(headerItem => {
            const sortDirection = this.headerData.find(x => x.data == headerItem.getAttribute('data-header')).sortDirection;
            if(sortDirection) {
                headerItem.classList.add(sortDirection === 'asc' ? 'opengridjs-sort-asc' : 'opengridjs-sort-desc');
            }

            headerItem.setAttribute('data-order', headerOrder++);
            // Add drag and drop event listeners
            headerItem.addEventListener('dragstart', e => this.handleDragStart(e));
            headerItem.addEventListener('dragover', e => this.handleDragOver(e));
            headerItem.addEventListener('dragenter', e => this.handleDragEnter(e));
            headerItem.addEventListener('dragleave', e => this.handleDragLeave(e));
            headerItem.addEventListener('drop', e => this.handleDrop(e));
            headerItem.addEventListener('dragend', e => this.handleDragEnd(e));
            
            const resizeHandle = headerItem.querySelector('.opengridjs-resize-handle');
            if(resizeHandle) {
                this.addResizeHandleEvents(resizeHandle, headerItem);
            }
        });
    }

    handleDragStart(e) {
        this.draggedColumn = e.target.closest('.opengridjs-grid-header-item');
        if (!this.draggedColumn) return;
        
        this.draggedColumn.classList.add('opengridjs-dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/html', this.draggedColumn.outerHTML);
    }

    handleDragOver(e) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
    }

    handleDragEnter(e) {
        e.preventDefault();
        const headerItem = e.target.closest('.opengridjs-grid-header-item');
        if (headerItem && headerItem !== this.draggedColumn) {
            headerItem.classList.add('opengridjs-drag-over');
        }
    }

    handleDragLeave(e) {
        const headerItem = e.target.closest('.opengridjs-grid-header-item');
        if (headerItem && !headerItem.contains(e.relatedTarget)) {
            headerItem.classList.remove('opengridjs-drag-over');
        }
    }

    handleDrop(e) {
        e.preventDefault();
        const dropTarget = e.target.closest('.opengridjs-grid-header-item');
        
        if (!dropTarget || !this.draggedColumn || dropTarget === this.draggedColumn) {
            return;
        }

        const draggedIndex = parseInt(this.draggedColumn.getAttribute('data-order'));
        const dropIndex = parseInt(dropTarget.getAttribute('data-order'));

        if (isNaN(draggedIndex) || isNaN(dropIndex) || 
            draggedIndex < 0 || dropIndex < 0 ||
            draggedIndex >= this.headerData.length || dropIndex >= this.headerData.length) {
            return;
        }

        // Reorder the header data
        const draggedHeader = this.headerData[draggedIndex];
        this.headerData.splice(draggedIndex, 1);
        this.headerData.splice(dropIndex, 0, draggedHeader);

        // Regenerate header and rerender. Invalidate the row-height cache so
        // that the re-measured wrapping lines up with the new column order;
        // updateColumnWidths re-applies cell styles consistently.
        this.generateGridHeader(null, this.headerData);
        this.invalidateRowHeightCache();
        this.updateColumnWidths();
        this.rerender();
    }

    handleDragEnd(e) {
        // Clean up drag state
        this.rootElement.querySelectorAll('.opengridjs-grid-header-item').forEach(item => {
            item.classList.remove('opengridjs-dragging', 'opengridjs-drag-over');
        });
        this.draggedColumn = null;
    }

    addResizeHandleEvents(resizeHandle, headerItem) {
        let isResizing = false;
        let startX = 0;
        let startWidth = 0;
        let headerIndex = 0;
        let wasResizing = false;

        resizeHandle.addEventListener('mousedown', (e) => {
            e.preventDefault();
            e.stopPropagation();
            
            isResizing = true;
            startX = e.clientX;
            startWidth = headerItem.offsetWidth;
            headerIndex = parseInt(headerItem.getAttribute('data-order'));
            
            headerItem.classList.add('opengridjs-resizing');
            headerItem.setAttribute('draggable', 'false');
            
            document.addEventListener('mousemove', handleMouseMove);
            document.addEventListener('mouseup', handleMouseUp);
        });

        resizeHandle.addEventListener('dblclick', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.autoResizeColumns();
        });

        const handleMouseMove = (e) => {
            if (!isResizing) return;

            const deltaX = e.clientX - startX;
            const minAllowedWidth = this.headerData[headerIndex].contentMinWidth || 80;
            const newWidth = Math.max(minAllowedWidth, startWidth + deltaX);

            // Use an explicit `width:` so row cells pin to the same value as
            // the header item — `min-width:` alone lets flex redistribute the
            // cell width, which makes text wrapping disagree with the header
            // in dynamic-row-height mode.
            this.headerData[headerIndex].width = `width:${newWidth}px`;
            headerItem.style.width = `${newWidth}px`;
            headerItem.style.flexGrow = '0';
            headerItem.style.flexShrink = '0';

            this.updateColumnWidths();
        };

        const handleMouseUp = () => {
            if (!isResizing) return;

            wasResizing = true;
            isResizing = false;
            headerItem.classList.remove('opengridjs-resizing');
            headerItem.setAttribute('draggable', 'true');

            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseUp);

            // Column width change affects text wrapping — invalidate row height cache.
            this.invalidateRowHeightCache();
            this.rerender();
            
            // Reset the flag after a short delay to prevent sort trigger
            setTimeout(() => {
                wasResizing = false;
            }, 10);
        };
        
        // Store reference to wasResizing flag on the header item
        headerItem._wasResizing = () => wasResizing;
    }

    updateColumnWidths() {
        this._percentReferenceWidth = 0;
        // Calculate content-based minimum widths first
        this.calculateContentMinWidths();
        
        const gridRows = this.rootElement.querySelectorAll('.opengridjs-grid-row');
        gridRows.forEach(row => {
            const columnItems = row.querySelectorAll('.opengridjs-grid-column-item');
            columnItems.forEach((item, index) => {
                if (this.headerData[index]) {
                    const columnStyle = this.getColumnStyle(this.headerData[index]);
                    item.style.cssText = columnStyle;
                }
            });
        });
        
        // Update header widths to match
        this.updateHeaderWidths();
    }

    calculateContentMinWidths() {
        // Get a sample of visible rows to calculate content widths
        const visibleRows = this.rootElement.querySelectorAll('.opengridjs-grid-row');
        const headerItems = this.rootElement.querySelectorAll('.opengridjs-grid-header-item');
        
        this.headerData.forEach((header, columnIndex) => {
            let maxContentWidth = 0;
            
            // Check header content width (text + actions)
            if (headerItems[columnIndex]) {
                const headerText = headerItems[columnIndex].querySelector('.opengridjs-header-text');
                const headerActions = headerItems[columnIndex].querySelector('.opengridjs-header-actions');
                
                if (headerText) {
                    const headerTextWidth = this.measureTextWidth(headerText.textContent, headerText);
                    let headerActionsWidth = 0;
                    
                    // Estimate actions width (filter button + sort indicator + gap)
                    if (headerActions) {
                        headerActionsWidth = 50; // Approximate width for filter button + sort indicator + spacing
                    }
                    
                    // Add padding (16px each side = 32px total) + actions width
                    const totalHeaderWidth = headerTextWidth + headerActionsWidth + 32;
                    maxContentWidth = Math.max(maxContentWidth, totalHeaderWidth);
                }
            }
            
            // Check a sample of cell contents.
            // In dynamic-row-height mode the row is *supposed* to grow to fit
            // wrapped text, so we must NOT pin the column's min width to the
            // longest single-line text measurement — that would force the
            // column wide enough for the text to never wrap.
            if (!this.dynamicRowHeight) {
                const sampleSize = Math.min(10, visibleRows.length); // Only check first 10 rows for performance
                for (let i = 0; i < sampleSize; i++) {
                    const row = visibleRows[i];
                    const cell = row.querySelectorAll('.opengridjs-grid-column-item')[columnIndex];
                    if (cell) {
                        const cellWidth = this.measureTextWidth(cell.textContent, cell);
                        // Add same padding as headers (16px each side = 32px total)
                        const totalCellWidth = cellWidth + 32;
                        maxContentWidth = Math.max(maxContentWidth, totalCellWidth);
                    }
                }
            }
            
            // Enforce minimum width of 80px
            header.contentMinWidth = Math.max(80, maxContentWidth);
        });
    }

    measureTextWidth(text, element) {
        try {
            const context = this._getMeasureContext();
            if (!context) {
                throw new Error('Canvas context not available');
            }

            // Get computed styles from the element
            const styles = window.getComputedStyle(element);
            context.font = `${styles.fontWeight} ${styles.fontSize} ${styles.fontFamily}`;

            // Measure the text
            const metrics = context.measureText(text || '');
            return Math.ceil(metrics.width);
        } catch (error) {
            // Fallback for environments without canvas support (like JSDOM tests)
            return this.estimateTextWidth(text, element);
        }
    }

    measureTextHeight(text, font, cellWidth, lineHeight) {
        const str = text == null ? '' : String(text);
        if (!str.trim()) return lineHeight;

        const usableWidth = Math.max(20, cellWidth);
        const ctx = this._getMeasureContext();

        if (!ctx) {
            // Fallback for environments without canvas: rough char-based estimate.
            const avgCharWidth = 7;
            const charsPerLine = Math.max(1, Math.floor(usableWidth / avgCharWidth));
            // Split on explicit newlines first, then wrap each segment.
            const segments = str.split(/\r?\n/);
            let totalLines = 0;
            for (const seg of segments) {
                totalLines += Math.max(1, Math.ceil(seg.length / charsPerLine));
            }
            return totalLines * lineHeight;
        }

        ctx.font = font;

        // Honor explicit newlines and wrap each segment independently.
        const segments = str.split(/\r?\n/);
        let totalLines = 0;
        for (const seg of segments) {
            if (!seg) { totalLines += 1; continue; }
            // Tokenize keeping whitespace so we approximate CSS overflow-wrap: break-word.
            const words = seg.split(/\s+/).filter(Boolean);
            if (words.length === 0) { totalLines += 1; continue; }

            let line = '';
            let lineCount = 1;
            for (const word of words) {
                const candidate = line ? `${line} ${word}` : word;
                if (ctx.measureText(candidate).width > usableWidth && line) {
                    lineCount++;
                    // If a single word is longer than the cell, account for extra line breaks.
                    if (ctx.measureText(word).width > usableWidth) {
                        lineCount += Math.max(0, Math.floor(ctx.measureText(word).width / usableWidth));
                    }
                    line = word;
                } else {
                    line = candidate;
                }
            }
            // Handle a final single unbreakable word wider than the cell.
            if (line && ctx.measureText(line).width > usableWidth) {
                lineCount += Math.max(0, Math.floor(ctx.measureText(line).width / usableWidth));
            }
            totalLines += lineCount;
        }

        return totalLines * lineHeight;
    }

    _getRowFontMetrics() {
        // Resolve font + line height from a currently rendered cell, falling back
        // to the header or reasonable defaults. Called from calculateRowHeights.
        let font = '400 14px -apple-system, BlinkMacSystemFont, sans-serif';
        let lineHeight = Math.ceil(14 * this.lineHeightMultiplier);

        const sample = this.rootElement.querySelector('.opengridjs-grid-column-item')
            || this.rootElement.querySelector('.opengridjs-grid-header-item');

        if (sample && typeof window !== 'undefined' && window.getComputedStyle) {
            try {
                const styles = window.getComputedStyle(sample);
                const fontWeight = styles.fontWeight || '400';
                const fontSize = styles.fontSize || '14px';
                const fontFamily = styles.fontFamily || 'sans-serif';
                font = `${fontWeight} ${fontSize} ${fontFamily}`;

                const parsedSize = parseFloat(fontSize);
                if (!isNaN(parsedSize) && parsedSize > 0) {
                    lineHeight = Math.ceil(parsedSize * this.lineHeightMultiplier);
                }
            } catch (e) {
                // stick with defaults
            }
        }
        return { font, lineHeight };
    }

    _getColumnPixelWidths() {
        // Resolve each column's current rendered width so we know how much room
        // text has to wrap into. Falls back to evenly distributing the container.
        const headerEls = this.rootElement.querySelectorAll('.opengridjs-grid-header-item');
        const widths = [];
        let anyResolved = false;
        this.headerData.forEach((_, i) => {
            const el = headerEls[i];
            const w = el ? el.offsetWidth : 0;
            if (w > 0) { anyResolved = true; }
            widths.push(w);
        });

        if (!anyResolved) {
            const container = this.rootElement.querySelector('.opengridjs-grid-header');
            const containerWidth = (container && container.offsetWidth) || this.rootElement.offsetWidth || 600;
            const fallback = Math.max(60, Math.floor(containerWidth / Math.max(1, this.headerData.length)));
            return this.headerData.map(() => fallback);
        }

        // Fill in zero widths with container-average fallback.
        const container = this.rootElement.querySelector('.opengridjs-grid-header');
        const containerWidth = (container && container.offsetWidth) || 600;
        const fallback = Math.max(60, Math.floor(containerWidth / Math.max(1, this.headerData.length)));
        return widths.map(w => (w > 0 ? w : fallback));
    }

    _stripHtml(value) {
        const str = value == null ? '' : String(value);
        if (!/<[^>]*>/.test(str)) return str;
        return str.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    }

    _resolveCellValue(rowData, field) {
        if (field == null) return undefined;
        if (typeof field === 'string' && field.includes('.')) {
            const keys = field.split('.');
            let cur = rowData;
            for (const k of keys) {
                if (cur == null) return undefined;
                cur = cur[k];
            }
            return cur;
        }
        return rowData ? rowData[field] : undefined;
    }

    calculateRowHeights() {
        if (!this.dynamicRowHeight) {
            // Fixed-height mode: every row uses gridRowPxSize.
            this.gridData.forEach(item => {
                item.height = this.gridRowPxSize;
            });
            return;
        }

        const columnWidths = this._getColumnPixelWidths();
        const { font, lineHeight } = this._getRowFontMetrics();
        // Horizontal padding budget (16px left + 16px right from --og-spacing-lg).
        const horizontalPadding = 32;

        this.gridData.forEach(item => {
            const cacheKey = item.data && item.data.id != null ? String(item.data.id) : null;
            const cached = cacheKey != null ? this._rowHeightCache.get(cacheKey) : null;
            if (cached != null) {
                item.height = cached;
                return;
            }

            let tallest = 0;
            this.headerData.forEach((header, colIdx) => {
                if (!header) return;
                let value = this._resolveCellValue(item.data, header.data);
                if (value == null || value === '') return;

                if (header.format && typeof header.format === 'function') {
                    try { value = header.format(value); } catch (e) { /* fall through */ }
                }

                const plain = this._stripHtml(value);
                if (!plain) return;

                const cellWidth = Math.max(20, (columnWidths[colIdx] || 120) - horizontalPadding);
                const h = this.measureTextHeight(plain, font, cellWidth, lineHeight);
                if (h > tallest) tallest = h;
            });

            const computed = Math.max(
                this.gridRowPxSize,
                Math.ceil(tallest + this.rowPadding)
            );
            item.height = computed;
            if (cacheKey != null) {
                this._rowHeightCache.set(cacheKey, computed);
            }
        });
    }

    buildPositionsArray() {
        let pos = 0;
        for (let i = 0; i < this.gridData.length; i++) {
            const item = this.gridData[i];
            item.position = pos;
            pos += item.height || this.gridRowPxSize;
        }
        this.totalHeight = pos;
    }

    invalidateRowHeightCache() {
        if (this._rowHeightCache) {
            this._rowHeightCache.clear();
        }
    }

    findFirstVisibleRowIndex(scrollTop) {
        const n = this.gridData.length;
        if (n === 0) return 0;
        let lo = 0;
        let hi = n - 1;
        let result = n;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const item = this.gridData[mid];
            const end = item.position + (item.height || this.gridRowPxSize);
            if (end > scrollTop) {
                result = mid;
                hi = mid - 1;
            } else {
                lo = mid + 1;
            }
        }
        return result;
    }

    findLastVisibleRowIndex(viewportBottom) {
        const n = this.gridData.length;
        if (n === 0) return -1;
        let lo = 0;
        let hi = n - 1;
        let result = -1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const item = this.gridData[mid];
            if (item.position < viewportBottom) {
                result = mid;
                lo = mid + 1;
            } else {
                hi = mid - 1;
            }
        }
        return result;
    }

    estimateTextWidth(text, element) {
        // Fallback method using DOM measurement
        const testElement = document.createElement('span');
        testElement.style.position = 'absolute';
        testElement.style.visibility = 'hidden';
        testElement.style.whiteSpace = 'nowrap';
        testElement.style.pointerEvents = 'none';
        
        // Copy relevant styles from the original element
        if (element && window.getComputedStyle) {
            const styles = window.getComputedStyle(element);
            testElement.style.font = styles.font;
            testElement.style.fontSize = styles.fontSize;
            testElement.style.fontFamily = styles.fontFamily;
            testElement.style.fontWeight = styles.fontWeight;
        } else {
            // Default styles for test environments
            testElement.style.fontSize = '14px';
            testElement.style.fontFamily = 'Arial, sans-serif';
            testElement.style.fontWeight = 'normal';
        }
        
        testElement.textContent = text || '';
        document.body.appendChild(testElement);
        
        let width = testElement.offsetWidth;
        document.body.removeChild(testElement);
        
        // If DOM measurement fails (like in JSDOM), use character-based estimation
        if (width === 0 && text) {
            // Rough estimation: assume average character width of 7px for 14px font
            const avgCharWidth = 7;
            width = (text.length * avgCharWidth);
        }
        
        return width;
    }

    updateHeaderWidths() {
        const headerItems = this.rootElement.querySelectorAll('.opengridjs-grid-header-item');
        headerItems.forEach((headerItem, index) => {
            if (this.headerData[index]) {
                const columnStyle = this.getColumnStyle(this.headerData[index]);
                headerItem.style.cssText = columnStyle;
            }
        });
    }

    /**
     * A percentage column width resolved to pixels against the grid's width, so the header and the row cells get
     * the same value. Left as a percentage it resolves against two different boxes: the header spans the full
     * width while the rows area is narrower by its vertical scrollbar, and the columns drift apart. The reference
     * width is taken once and refreshed only in updateColumnWidths, which restyles header and rows together.
     */
    resolvePercentWidths(style) {
        if (!style || !style.includes('%')) return style;
        if (!this._percentReferenceWidth) this._percentReferenceWidth = this.rootElement.clientWidth;
        const reference = this._percentReferenceWidth;
        if (!reference) return style;
        return style.replace(/(\d+(?:\.\d+)?)%/g, (match, percent) => `${Math.floor(reference * parseFloat(percent) / 100)}px`);
    }

    getColumnStyle(header) {
        let baseStyle = this.resolvePercentWidths(header.width);
        let minWidthConstraint = '';

        // Add content-based minimum width if calculated
        if (header.contentMinWidth) {
            minWidthConstraint = `min-width: ${header.contentMinWidth}px; `;
        }

        // Ensure consistent styling between headers and cells
        if (baseStyle.includes('min-width') || baseStyle.includes('width:')) {
            // Pin flex-basis to an explicit pixel size so header and row cells
            // resolve to the same width. Without this, `flex-basis: auto` uses
            // max-content per item, and a header with a filter icon + resize
            // handle ends up wider than the matching narrow cell (e.g. a
            // numeric column) under the same min-width. Use the larger of the
            // user-specified column width and the measured content minimum.
            const pxMatch = baseStyle.match(/(\d+(?:\.\d+)?)px/);
            const explicitPx = pxMatch ? parseFloat(pxMatch[1]) : 0;
            const basisPx = Math.max(explicitPx, header.contentMinWidth || 0);
            const basisDecl = basisPx > 0 ? `flex-basis: ${basisPx}px; ` : '';
            // Fixed width columns should not grow or shrink, but respect content min-width
            return `${minWidthConstraint}${baseStyle}; ${basisDecl}flex-grow: 0; flex-shrink: 0; box-sizing: border-box;`;
        } else {
            // Percentage or flex-based columns can grow but still respect content min-width
            return `${minWidthConstraint}${baseStyle}; box-sizing: border-box;`;
        }
    }

    autoResizeColumns() {
        const gridHeader = this.rootElement.querySelector('.opengridjs-grid-header');
        if (!gridHeader) return;

        const containerWidth = gridHeader.offsetWidth;

        // Calculate total fixed width from columns that opt out of autoresize
        let fixedWidth = 0;
        let autoResizeCount = 0;
        this.headerData.forEach(header => {
            if (header && header.autoresize === false) {
                const headerEl = gridHeader.querySelector(`[data-header='${header.data}']`);
                fixedWidth += headerEl ? headerEl.offsetWidth : 0;
            } else if (header) {
                autoResizeCount++;
            }
        });

        if (autoResizeCount === 0) return;

        const equalWidth = Math.floor((containerWidth - fixedWidth) / autoResizeCount);

        // Only resize columns that allow autoresize
        this.headerData.forEach(header => {
            if (header && header.autoresize !== false) {
                header.width = `width:${equalWidth}px`;
            }
        });

        // Re-render the grid with new column widths
        this.generateGridHeader(null, this.headerData);
        // Column widths changed — invalidate row height cache so wrapping re-measures.
        this.invalidateRowHeightCache();
        this.rerender();
    }

    generateGridRows() {
        const gridRowsContainer = this.rootElement.querySelector('.opengridjs-grid-rows-container');
        gridRowsContainer.style.height = `${this.gridRowPxVisibleArea}px`;
        gridRowsContainer.innerHTML = "<div class='opengridjs-grid-rows'></div>";

        const gridRows = this.rootElement.querySelector(".opengridjs-grid-rows");
        // totalHeight is maintained by buildPositionsArray (called from processData).
        // It equals gridRowPxSize * rowCount in fixed-height mode, so backward-compatible.
        const containerHeight = this.totalHeight || (this.gridRowPxSize * this.gridData.length);
        gridRows.style.height = `${containerHeight}px`;

        this.renderVisible(gridRowsContainer, gridRows);
    }

    rerender() {
        if (this.filteredData) {
            // filteredData is already raw data, not grid data items
            this.processData(this.filteredData);
        } else {
            this.processData(this.gridData.map(x => x.data));
        }
        this.generateGridRows();
    }

    renderVisible(gridRowsContainer, gridRows) {
        if (!gridRowsContainer || !gridRows) return;
        if (this.gridData.length === 0) {
            this.createContextMenu(this.contextMenuItems);
            return;
        }

        const scrollTop = gridRowsContainer.scrollTop || 0;
        const viewportBottom = scrollTop + this.gridRowPxVisibleArea;

        // Binary search over the (variable-height) positions.
        let firstIdx = this.findFirstVisibleRowIndex(scrollTop);
        let lastIdx = this.findLastVisibleRowIndex(viewportBottom);

        // Buffer of ~2 rows above and below for smooth scrolling.
        const buffer = 2;
        firstIdx = Math.max(0, firstIdx - buffer);
        lastIdx = Math.min(this.gridData.length - 1, (lastIdx < 0 ? firstIdx : lastIdx) + buffer);

        // Remove previously rendered rows that fell outside the range.
        for (let i = 0; i < this.gridData.length; i++) {
            const item = this.gridData[i];
            if (item.isRendered && (i < firstIdx || i > lastIdx)) {
                this.removeRow(item);
            }
        }

        // Render rows inside the visible range.
        for (let i = firstIdx; i <= lastIdx; i++) {
            const item = this.gridData[i];
            if (!item.isRendered) {
                this.addRow(gridRows, item);
            }
        }

        this.createContextMenu(this.contextMenuItems);
    }

    /**
     * The grid's container: the element with this class (the original behaviour), or else the element with this
     * id, as the README's "containerId" describes. Throws a clear error when neither exists.
     */
    static findContainer(name) {
        let byClass = null;
        try { byClass = document.querySelector(`.${name}`); } catch (e) { /* not a valid class selector: try the id */ }
        const container = byClass || document.getElementById(name);
        if (!container) {
            throw new Error(`OpenGrid: no element with class or id "${name}" to hold the grid`);
        }
        return container;
    }

    /**
     * Every cell's content sits in one wrapper. The cell itself is a flex box (for vertical centring), and a
     * formatter that returns mixed content ("text <a>link</a> more") would otherwise become several flex items:
     * stacked on separate lines with dynamic row heights, run together without spaces with fixed ones.
     */
    static cellContent(html) {
        return `<div class='opengridjs-cell-content'>${html}</div>`;
    }

    addRow(gridRows, rowItem) {
        rowItem.isRendered = true;
        const rowHeight = rowItem.height || this.gridRowPxSize;
        const rowClassName = `opengridjs-grid-row-${rowItem.position}`;
        const heightStyle = this.dynamicRowHeight ? `height:${rowHeight}px; ` : '';
        gridRows.innerHTML += `<div data-id='${rowItem.data.id}' class='opengridjs-grid-row ${rowClassName}' style='${heightStyle}top:${rowItem.position}px'></div>`;
        const gridRow = gridRows.getElementsByClassName(rowClassName)[0];

        gridRow.innerHTML = this.headerData.map(header => {
            let found = '&nbsp;';

            if(header.data.includes('.')){
                const keys = header.data.split('.');
                found = rowItem.data;
                keys.forEach(key => {
                    found = found[key];
                });
            }else{
                found = rowItem.data[header.data] ?? '&nbsp;';
            }

            var formatter = header.format;

            if (formatter) {
                found = formatter(found);
            }

            const columnStyle = this.getColumnStyle(header);
            return `<div class='opengridjs-grid-column-item' style='${columnStyle}'>${OpenGrid.cellContent(found)}</div>`;
        }).join('');
    }

    removeRow(rowItem) {
        rowItem.isRendered = false;
        const rowClassName = `opengridjs-grid-row-${rowItem.position}`;
        const found = document.querySelector(`.${rowClassName}`);
        if (found) {
            found.remove();
        }
    }

    addEventListeners(setup) {
        const gridRowsContainer = this.rootElement.querySelector('.opengridjs-grid-rows-container');
        const debouncedLoadMore = this.debounce(() => {
            if (this.isNearBottom(gridRowsContainer) && this.canLoadMoreData && !this.isLoadingMoreData) {
                this.isLoadingMoreData = true;
                this.loadMoreDataFunction(() => {
                    this.isLoadingMoreData = false;
                });
            }
        }, 300);
        gridRowsContainer.addEventListener('scroll', debouncedLoadMore);
        gridRowsContainer.addEventListener('scroll', () => {
            this.rerender();
            this.closeContextMenu()

            if (this.isNearBottom(gridRowsContainer) && this.canLoadMoreData && this.loadMoreDataFunction) {
                this.loadMoreDataFunction();
            }
        });
        this.addHeaderActions();
    }

    addHeaderActions() {
        const gridHeader = this.rootElement.querySelector(".opengridjs-grid-header");
        gridHeader.addEventListener('click', e => {
            // Check if click is on filter button
            if (e.target.classList.contains('opengridjs-filter-button')) {
                e.stopPropagation();
                this.toggleFilterMenu(e.target);
                return;
            }
            
            // Check if this click is from a resize operation
            const headerItem = e.target.closest('.opengridjs-grid-header-item');
            if (headerItem && headerItem._wasResizing && headerItem._wasResizing()) {
                return; // Don't sort if we just finished resizing
            }
            
            const header = e.target.getAttribute("data-header") || e.target.closest('.opengridjs-grid-header-item')?.getAttribute("data-header");
            const headerData = this.headerData.find(x => x.data == header);

            if(headerData) {
                headerData.sortDirection = headerData.sortDirection == null || headerData.sortDirection == 'desc' ? 'asc' : 'desc';
                const sortDirection = headerData.sortDirection;

                this.sortState = {
                    header: header,
                    sortDirection: sortDirection
                };

                const headerElements = Array.from(gridHeader.getElementsByClassName('opengridjs-grid-header-item'));
                headerElements.forEach(headerElement => {
                    headerElement.classList.remove('opengridjs-sort-asc', 'opengridjs-sort-desc');
                    if (headerElement.getAttribute('data-header') === header) {
                        headerElement.classList.add(sortDirection === 'asc' ? 'opengridjs-sort-asc' : 'opengridjs-sort-desc');
                    }
                });

                // If filters are active, reapply them with sorting
                if (Object.keys(this.columnFilters).length > 0) {
                    this.applyAllFilters();
                } else {
                    this.sortData();
                    this.rerender();
                }
                this.closeContextMenu()
            }
        });

        // Add right-click context menu for header columns to open filter menu
        gridHeader.addEventListener('contextmenu', e => {
            const headerItem = e.target.closest('.opengridjs-grid-header-item');
            if (headerItem) {
                e.preventDefault();
                e.stopPropagation();
                
                const column = headerItem.getAttribute('data-header');
                if (column) {
                    // Find the filter button for this column and trigger filter menu
                    const filterButton = headerItem.querySelector('.opengridjs-filter-button');
                    if (filterButton) {
                        this.toggleFilterMenu(filterButton);
                    }
                }
            }
        });
    }

    sortData() {
        // Only sort if we have a sort state
        if (!this.sortState.header) return;

        this.gridData.sort((a, b) => {
            a = a.data[this.sortState.header];
            b = b.data[this.sortState.header];

            if (a == null) return b == null ? 0 : -1;
            if (b == null) return 1;

            if (this.sortState.sortDirection == 'asc') return a > b ? 1 : (a < b ? -1 : 0);
            if (this.sortState.sortDirection == 'desc') return a > b ? -1 : (a < b ? 1 : 0);
        });

        // Force re-render on next pass; positions are rebuilt by buildPositionsArray.
        this.gridData.forEach((item) => {
            item.isRendered = false;
        });
    }
    searchFilter(term) {
        const filteredData = this.originalData.filter(row => {
            return Object.values(row).some(value =>
                value.toString().toLowerCase().includes(term.toString().toLowerCase())
            );
        });
        this.processData(filteredData);
        this.rerender();
    }

    reset() {
        this.processData(this.originalData);
        this.rerender();
    }

    createContextMenu(options) {
        // Create default context menu if none provided
        if (!options) {
            options = [
                { 
                    actionName: 'Copy Row', 
                    actionFunctionName: 'copyRow', 
                    className: 'opengridjs-copy-row',
                    isBuiltIn: true
                },
                { 
                    actionName: 'Export to CSV', 
                    actionFunctionName: 'exportToCSV', 
                    className: 'opengridjs-export-csv',
                    isBuiltIn: true
                }
            ];
        }

        if (options) {
            const gridRows = this.rootElement.querySelectorAll('.opengridjs-grid-row');
            gridRows.forEach(gridRow => {
                if (gridRow.getAttribute('data-has-context-menu') === 'true') {
                    return;
                }

                gridRow.addEventListener('contextmenu', e => {
                    e.preventDefault();
                    this.closeContextMenu();
                    gridRow.classList.add('opengridjs-selected-grid-row');
                    gridRow.setAttribute('data-has-context-menu', 'true');

                    const id = gridRow.getAttribute("data-id");

                    if(id === "undefined") {
                        console.error("No Id detected in the selected row");
                        return;
                    }

                    this.gridSelectedObject = this.gridData.find(x => x.data.id.toString() === id).data;

                    const title = this.contextMenuTitle ?? "Actions";
                    
                    // Get the grid container's position relative to the viewport
                    const gridRect = this.rootElement.getBoundingClientRect();
                    const left = `${e.clientX - gridRect.left}px`;
                    const top = `${e.clientY - gridRect.top}px`;
                    
                    const selections = `
                <div class="opengridjs-contextMenu" style="left:${left}; top: ${top}">
                    <div class="opengridjs-title">${title}</div><hr/>
                    ${options.map((option, index) => `<button data-id="${id}" class="opengridjs-context-menu-button ${option.className} opengridjs-btn" data-action="${option.actionFunctionName}" data-built-in="${option.isBuiltIn || false}">${option.actionName}</button>`).join('')}
                    <br/>&nbsp;
                </div>`;

                    this.rootElement.querySelector('.opengridjs-grid-additional').innerHTML += selections;

                    this.rootElement.querySelectorAll('.opengridjs-context-menu-button').forEach(button => {
                        button.addEventListener('click', (event) => {
                            const actionFunctionName = event.target.getAttribute('data-action');
                            const isBuiltIn = event.target.getAttribute('data-built-in') === 'true';
                            
                            if (isBuiltIn) {
                                // Call the built-in method with appropriate parameters
                                if (actionFunctionName === 'copyRow') {
                                    this.copyRow(this.gridSelectedObject);
                                } else if (actionFunctionName === 'exportToCSV') {
                                    this.exportToCSV();
                                } else if (typeof this[actionFunctionName] === 'function') {
                                    this[actionFunctionName](this.gridSelectedObject);
                                }
                            } else {
                                // Call external function from window object (legacy behavior)
                                if (window[actionFunctionName]) {
                                    window[actionFunctionName](this.gridSelectedObject);
                                }
                            }
                            this.closeContextMenu();
                        });
                    });
                });

                gridRow.addEventListener('click', () => this.closeContextMenu());
            });
        }
    }

    copyRow(rowData) {
        try {
            // Convert row data to a formatted string
            const formattedData = Object.entries(rowData)
                .map(([key, value]) => `${key}: ${value}`)
                .join('\n');
            
            // Use the modern Clipboard API if available
            if (navigator.clipboard && window.isSecureContext) {
                navigator.clipboard.writeText(formattedData).then(() => {
                    console.log('Row data copied to clipboard');
                }).catch(err => {
                    console.error('Failed to copy to clipboard:', err);
                    this.fallbackCopyToClipboard(formattedData);
                });
            } else {
                // Fallback for older browsers or non-secure contexts
                this.fallbackCopyToClipboard(formattedData);
            }
        } catch (error) {
            console.error('Error copying row data:', error);
        }
    }

    fallbackCopyToClipboard(text) {
        // Create a temporary textarea element
        const textArea = document.createElement('textarea');
        textArea.value = text;
        textArea.style.position = 'fixed';
        textArea.style.left = '-999999px';
        textArea.style.top = '-999999px';
        document.body.appendChild(textArea);
        
        try {
            textArea.focus();
            textArea.select();
            document.execCommand('copy');
            console.log('Row data copied to clipboard (fallback)');
        } catch (err) {
            console.error('Fallback copy failed:', err);
        } finally {
            document.body.removeChild(textArea);
        }
    }

    exportToCSV() {
        const items = this.gridData.map(x => x.data);
        const replacer = (key, value) => value === null ? '' : value;
        const header = Object.keys(items[0]);
        let csv = items.map(row => header.map(fieldName => JSON.stringify(row[fieldName], replacer)).join(','));
        csv.unshift(header.join(','));
        csv = csv.join('\r\n');

        const csvBlob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const csvUrl = URL.createObjectURL(csvBlob);
        const link = document.createElement('a');
        link.href = csvUrl;
        link.setAttribute('download', 'export.csv');
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }

    closeContextMenu(action) {
        // Only close context menus within this grid instance
        this.rootElement.querySelectorAll('.opengridjs-contextMenu').forEach(item => item.remove());
        this.rootElement.querySelectorAll('.opengridjs-selected-grid-row').forEach(item => item.classList.remove('opengridjs-selected-grid-row'));
        if (action) {
            action(this.gridSelectedObject);
        }
    }

    isNearBottom(container) {
        var result = container.scrollHeight == container.scrollTop + this.gridRowPxVisibleArea + 4;
        if(result && !this.loadedAtGridHeight.includes(container.scrollTop)) {
            this.loadedAtGridHeight.push(container.scrollTop);
            return true;
        }
        return false;
    }

    appendData(newData) {
        if (typeof newData === 'function') {
            newData().then(fetchedData => {
                if (fetchedData && fetchedData.length > 0) {
                    this.originalData = [...this.originalData, ...fetchedData];
                    // Keep existing row height cache — appended rows just miss and get measured.
                    this.processData(this.originalData);
                    this.rerender();
                } else {
                    this.canLoadMoreData = false;
                }
            });
        } else {
            if (newData && newData.length > 0) {
                this.originalData = [...this.originalData, ...newData];
                this.processData(this.originalData);
                this.rerender();
            } else {
                this.canLoadMoreData = false;
            }
        }
    }

    updateData(newData) {
        // Full data replacement invalidates all cached row heights.
        this.invalidateRowHeightCache();
        if (typeof newData === 'function') {
            newData().then(fetchedData => {
                this.originalData = fetchedData;
                this.processData(this.originalData);
                this.rerender();
            });
        } else {
            this.originalData = newData;
            this.processData(this.originalData);
            this.rerender();
        }
    }

    updateRecordData(newData, options = {}) {
        const { 
            animate = true, 
            preservePosition = true,
            highlightDuration = 2000 
        } = options;

        // Ensure newData is an array
        const recordsToUpdate = Array.isArray(newData) ? newData : [newData];
        
        recordsToUpdate.forEach(newRecord => {
            if (!newRecord.id) {
                console.warn('Record update requires an id field:', newRecord);
                return;
            }

            // Find existing record in original data
            const existingIndex = this.originalData.findIndex(item => item.id.toString() === newRecord.id.toString());
            
            if (existingIndex !== -1) {
                const oldRecord = this.originalData[existingIndex];
                
                // Store old values for animation comparison
                const changedFields = {};
                Object.keys(newRecord).forEach(key => {
                    if (oldRecord[key] !== newRecord[key]) {
                        changedFields[key] = {
                            oldValue: oldRecord[key],
                            newValue: newRecord[key],
                            isNumeric: !isNaN(oldRecord[key]) && !isNaN(newRecord[key])
                        };
                    }
                });

                // Update the record in original data
                this.originalData[existingIndex] = { ...oldRecord, ...newRecord };

                // Record content changed — evict this row's cached height so the
                // next full recalculation re-measures it.
                if (this._rowHeightCache && newRecord.id != null) {
                    this._rowHeightCache.delete(String(newRecord.id));
                }

                // Update in filtered data if it exists
                if (this.filteredData) {
                    const filteredIndex = this.filteredData.findIndex(item => item.id.toString() === newRecord.id.toString());
                    if (filteredIndex !== -1) {
                        this.filteredData[filteredIndex] = { ...this.filteredData[filteredIndex], ...newRecord };
                    }
                }

                // Update the visual representation without full rerender if preservePosition is true
                if (preservePosition) {
                    this.updateRecordVisually(newRecord.id, newRecord, changedFields, animate, highlightDuration);
                } else {
                    // Full rerender if position preservation is not required
                    if (this.filteredData) {
                        this.processData(this.filteredData);
                    } else {
                        this.processData(this.originalData);
                    }
                    this.rerender();
                }
            } else {
                console.warn('Record with id not found for update:', newRecord.id);
            }
        });
    }

    updateRecordVisually(recordId, newData, changedFields, animate, highlightDuration) {
        // Find the visual row element
        const rowElement = this.rootElement.querySelector(`[data-id="${recordId}"]`);
        
        if (!rowElement) {
            return; // Row not currently visible
        }

        // Update each column that has changed
        const columnItems = rowElement.querySelectorAll('.opengridjs-grid-column-item');
        
        columnItems.forEach((columnItem, index) => {
            if (index >= this.headerData.length) return;
            
            const headerInfo = this.headerData[index];
            const fieldName = headerInfo.data;
            
            if (changedFields[fieldName]) {
                const change = changedFields[fieldName];
                let displayValue = newData[fieldName];
                
                // Apply formatter if available
                if (headerInfo.format && typeof headerInfo.format === 'function') {
                    displayValue = headerInfo.format(displayValue);
                }
                
                // Update the content
                columnItem.innerHTML = OpenGrid.cellContent(displayValue || '&nbsp;');
                
                if (animate) {
                    this.animateFieldChange(columnItem, change, highlightDuration);
                }
            }
        });
    }

    animateFieldChange(element, change, duration) {
        // Remove any existing animation classes
        element.classList.remove('opengridjs-field-updated', 'opengridjs-field-increased', 'opengridjs-field-decreased');
        
        if (change.isNumeric) {
            const oldNum = parseFloat(change.oldValue);
            const newNum = parseFloat(change.newValue);
            
            if (newNum > oldNum) {
                element.classList.add('opengridjs-field-increased');
            } else if (newNum < oldNum) {
                element.classList.add('opengridjs-field-decreased');
            } else {
                element.classList.add('opengridjs-field-updated');
            }
        } else {
            element.classList.add('opengridjs-field-updated');
        }
        
        // Remove animation classes after duration
        setTimeout(() => {
            element.classList.remove('opengridjs-field-updated', 'opengridjs-field-increased', 'opengridjs-field-decreased');
        }, duration);
    }

    stopLoadingMoreData() {
        this.canLoadMoreData = false;
    }

    toggleFilterMenu(filterButton) {
        const column = filterButton.getAttribute('data-column');
        const existingMenu = this.rootElement.querySelector('.opengridjs-filter-menu');
        
        // Close existing menu if clicking the same button
        if (existingMenu && existingMenu.getAttribute('data-column') === column) {
            existingMenu.remove();
            return;
        }
        
        // Close any existing menu
        if (existingMenu) {
            existingMenu.remove();
        }
        
        // Create and show new filter menu
        this.showFilterMenu(filterButton, column);
    }

    showFilterMenu(filterButton, column) {
        // Get unique values from the column
        const uniqueValues = this.getUniqueColumnValues(column);
        
        // Get current filter state for this column
        const currentFilter = this.columnFilters[column] || new Set(uniqueValues);
        
        // Create filter menu
        const filterMenu = document.createElement('div');
        filterMenu.className = 'opengridjs-filter-menu';
        filterMenu.setAttribute('data-column', column);
        
        // Position the menu below the header item (centered under the header text)
        const headerItem = filterButton.closest('.opengridjs-grid-header-item');
        const headerItemRect = headerItem.getBoundingClientRect();
        const gridRect = this.rootElement.getBoundingClientRect();
        
        // Calculate center position of the header item
        const headerCenter = headerItemRect.left + (headerItemRect.width / 2) - gridRect.left;
        const menuWidth = 250; // Min width from CSS
        const leftPosition = Math.max(0, headerCenter - (menuWidth / 2));
        
        filterMenu.style.position = 'absolute';
        filterMenu.style.left = `${leftPosition}px`;
        filterMenu.style.top = `${headerItemRect.bottom - gridRect.top}px`;
        filterMenu.style.zIndex = '1000';
        
        // Build menu content
        let menuContent = `
            <div class="opengridjs-filter-menu-header">
                <button class="opengridjs-filter-select-all">Select All</button>
                <button class="opengridjs-filter-clear-all">Clear All</button>
            </div>
            <div class="opengridjs-filter-search">
                <input type="text" placeholder="Search..." class="opengridjs-filter-search-input">
            </div>
            <div class="opengridjs-filter-options">`;
        
        uniqueValues.forEach(value => {
            const displayValue = value === null || value === undefined || value === '' ? '(Empty)' : value;
            const isChecked = currentFilter.has(value);
            menuContent += `
                <label class="opengridjs-filter-option">
                    <input type="checkbox" value="${this.escapeHtml(String(value))}" ${isChecked ? 'checked' : ''}>
                    <span>${this.escapeHtml(String(displayValue))}</span>
                </label>`;
        });
        
        menuContent += `
            </div>
            <div class="opengridjs-filter-menu-footer">
                <button class="opengridjs-filter-apply">Apply</button>
                <button class="opengridjs-filter-cancel">Cancel</button>
            </div>`;
        
        filterMenu.innerHTML = menuContent;
        
        // Add menu to grid
        this.rootElement.querySelector('.opengridjs-grid-additional').appendChild(filterMenu);
        
        // Add event listeners
        this.attachFilterMenuEvents(filterMenu, column, uniqueValues);
        
        // Close menu when clicking outside
        setTimeout(() => {
            document.addEventListener('click', this.closeFilterMenuOnClickOutside);
        }, 0);
    }

    attachFilterMenuEvents(filterMenu, column, uniqueValues) {
        // Select All button
        filterMenu.querySelector('.opengridjs-filter-select-all').addEventListener('click', () => {
            filterMenu.querySelectorAll('.opengridjs-filter-option input').forEach(checkbox => {
                checkbox.checked = true;
            });
        });
        
        // Clear All button
        filterMenu.querySelector('.opengridjs-filter-clear-all').addEventListener('click', () => {
            filterMenu.querySelectorAll('.opengridjs-filter-option input').forEach(checkbox => {
                checkbox.checked = false;
            });
        });
        
        // Search functionality
        const searchInput = filterMenu.querySelector('.opengridjs-filter-search-input');
        searchInput.addEventListener('input', (e) => {
            const searchTerm = e.target.value.toLowerCase();
            filterMenu.querySelectorAll('.opengridjs-filter-option').forEach(option => {
                const text = option.querySelector('span').textContent.toLowerCase();
                option.style.display = text.includes(searchTerm) ? 'flex' : 'none';
            });
        });
        
        // Apply button
        filterMenu.querySelector('.opengridjs-filter-apply').addEventListener('click', () => {
            const selectedValues = new Set();
            filterMenu.querySelectorAll('.opengridjs-filter-option input:checked').forEach(checkbox => {
                const value = checkbox.value;
                // Convert back to original type
                const originalValue = uniqueValues.find(v => String(v) === value);
                selectedValues.add(originalValue);
            });
            
            this.applyColumnFilter(column, selectedValues);
            filterMenu.remove();
            document.removeEventListener('click', this.closeFilterMenuOnClickOutside);
        });
        
        // Cancel button
        filterMenu.querySelector('.opengridjs-filter-cancel').addEventListener('click', () => {
            filterMenu.remove();
            document.removeEventListener('click', this.closeFilterMenuOnClickOutside);
        });
    }

    closeFilterMenuOnClickOutside = (e) => {
        const filterMenu = this.rootElement.querySelector('.opengridjs-filter-menu');
        if (filterMenu && e.target && !filterMenu.contains(e.target) &&
            !(e.target.classList && e.target.classList.contains('opengridjs-filter-button'))) {
            filterMenu.remove();
            document.removeEventListener('click', this.closeFilterMenuOnClickOutside);
        }
    }

    getUniqueColumnValues(column) {
        const values = new Set();
        const dataToUse = this.originalData || this.gridData.map(item => item.data);
        
        dataToUse.forEach(row => {
            let value = row[column];
            values.add(value);
        });
        
        return Array.from(values).sort((a, b) => {
            if (a === null || a === undefined) return 1;
            if (b === null || b === undefined) return -1;
            if (typeof a === 'string' && typeof b === 'string') {
                return a.localeCompare(b);
            }
            return a > b ? 1 : a < b ? -1 : 0;
        });
    }

    applyColumnFilter(column, selectedValues) {
        // Store the filter
        if (selectedValues.size === this.getUniqueColumnValues(column).length) {
            // If all values are selected, remove the filter
            delete this.columnFilters[column];
        } else {
            this.columnFilters[column] = selectedValues;
        }
        
        // Apply all filters
        this.applyAllFilters();
        
        // Update visual indicator
        this.updateFilterIndicators();
    }

    applyAllFilters() {
        // Start with original data
        let filteredData = [...this.originalData];
        
        // Apply each column filter
        Object.keys(this.columnFilters).forEach(column => {
            const allowedValues = this.columnFilters[column];
            filteredData = filteredData.filter(row => {
                return allowedValues.has(row[column]);
            });
        });
        
        // Store filtered data and rerender
        this.filteredData = filteredData;
        this.processData(filteredData);
        // Sort data after processing if we have an active sort
        if (this.sortState && this.sortState.header) {
            this.sortData();
        }
        this.rerender();
    }

    updateFilterIndicators() {
        // Update filter button appearance for columns with active filters
        const headerItems = this.rootElement.querySelectorAll('.opengridjs-grid-header-item');
        headerItems.forEach(headerItem => {
            const column = headerItem.getAttribute('data-header');
            const filterButton = headerItem.querySelector('.opengridjs-filter-button');
            
            if (filterButton) {
                if (this.columnFilters[column] && this.columnFilters[column].size > 0) {
                    filterButton.classList.add('opengridjs-filter-active');
                } else {
                    filterButton.classList.remove('opengridjs-filter-active');
                }
            }
        });
    }

    clearAllFilters() {
        this.columnFilters = {};
        this.filteredData = null;
        this.processData(this.originalData);
        // Maintain sort if one exists
        if (this.sortState && this.sortState.header) {
            this.sortData();
        }
        this.rerender();
        this.updateFilterIndicators();
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
}

// Export for Node.js/Jest (enables test coverage tracking)
if (typeof module !== 'undefined' && module.exports) {
    module.exports = OpenGrid;
}
