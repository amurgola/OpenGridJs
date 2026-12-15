/**
 * A percentage columnWidth is resolved to pixels once, against the grid's width, so header and row cells get the
 * same width. Left as a percentage it resolved against the full-width header and the scrollbar-narrowed rows area,
 * and every column after it drifted out of line.
 */

const OpenGrid = require('../src/opengrid.js');

describe('Percentage column widths', () => {
    let container;

    beforeEach(() => {
        container = document.createElement('div');
        container.className = 'percent-grid';
        Object.defineProperty(container, 'clientWidth', { configurable: true, value: 1000 });
        document.body.appendChild(container);
    });

    afterEach(() => {
        document.body.innerHTML = '';
    });

    const setup = {
        columnHeaderNames: [
            { columnName: 'id', columnWidth: '100px', autoresize: false },
            { columnName: 'fact', columnWidth: '42%', autoresize: false },
            { columnName: 'status' }
        ]
    };

    test('header and row cells get the same pixel width for a percentage column', () => {
        new OpenGrid('percent-grid', [{ id: 1, fact: 'a', status: 'Gap' }], 300, setup);

        const headerStyle = container.querySelectorAll('.opengridjs-grid-header-item')[1].getAttribute('style');
        const cellStyle = container.querySelector('.opengridjs-grid-row').children[1].getAttribute('style');
        expect(headerStyle).toContain('min-width:420px');
        expect(headerStyle).toContain('flex-basis: 420px');
        expect(cellStyle).toContain('flex-basis: 420px');
        expect(headerStyle).not.toContain('%');
    });

    test('rows drawn after the grid changes size still match the header', () => {
        const grid = new OpenGrid('percent-grid', [{ id: 1, fact: 'a', status: 'Gap' }], 300, setup);
        Object.defineProperty(container, 'clientWidth', { configurable: true, value: 800 });

        expect(grid.getColumnStyle(grid.headerData[1])).toContain('flex-basis: 420px');

        grid.updateColumnWidths();
        expect(grid.getColumnStyle(grid.headerData[1])).toContain('flex-basis: 336px');
        expect(container.querySelectorAll('.opengridjs-grid-header-item')[1].getAttribute('style')).toContain('flex-basis: 336px');
    });

    test('without a measurable width the percentage is left as it was', () => {
        Object.defineProperty(container, 'clientWidth', { configurable: true, value: 0 });
        new OpenGrid('percent-grid', [{ id: 1, fact: 'a', status: 'Gap' }], 300, setup);

        expect(container.querySelectorAll('.opengridjs-grid-header-item')[1].getAttribute('style')).toContain('min-width:42%');
    });
});
