/**
 * The container can be named by class (original behaviour) or by id (as the README's "containerId" says), and every
 * cell's content sits in one wrapper so mixed formatter output flows as text instead of becoming separate flex items.
 */

const OpenGrid = require('../src/opengrid.js');

describe('Container lookup', () => {
    afterEach(() => {
        document.body.innerHTML = '';
    });

    test('finds the container by class', () => {
        document.body.innerHTML = '<div class="by-class"></div>';
        const grid = new OpenGrid('by-class', [{ id: 1, name: 'A' }], 300);
        expect(grid.rootElement).toBe(document.querySelector('.by-class'));
    });

    test('finds the container by id', () => {
        document.body.innerHTML = '<div id="by-id"></div>';
        const grid = new OpenGrid('by-id', [{ id: 1, name: 'A' }], 300);
        expect(grid.rootElement).toBe(document.getElementById('by-id'));
        expect(grid.rootElement.classList.contains('opengridjs-grid')).toBe(true);
    });

    test('prefers the class when one element has the class and another the id', () => {
        document.body.innerHTML = '<div id="same"></div><div class="same"></div>';
        const grid = new OpenGrid('same', [{ id: 1, name: 'A' }], 300);
        expect(grid.rootElement).toBe(document.querySelector('.same'));
    });

    test('an id that is not a valid class selector still works', () => {
        document.body.innerHTML = '<div id="grid:1"></div>';
        const grid = new OpenGrid('grid:1', [{ id: 1, name: 'A' }], 300);
        expect(grid.rootElement.id).toBe('grid:1');
    });

    test('a missing container throws a clear error', () => {
        expect(() => new OpenGrid('missing', [], 300)).toThrow('no element with class or id "missing"');
    });
});

describe('Cell content wrapper', () => {
    beforeEach(() => {
        document.body.innerHTML = '<div class="cells"></div>';
    });

    afterEach(() => {
        document.body.innerHTML = '';
    });

    const firstCellOf = (column) =>
        document.querySelector(`.opengridjs-grid-row .opengridjs-grid-column-item:nth-child(${column})`);

    test('mixed formatter output is one child of the cell, with its spaces kept', () => {
        new OpenGrid('cells', [{ id: 1, note: 'x' }], 300, {
            columnHeaderNames: [{ columnName: 'id' }, { columnName: 'note', format: () => 'see <a href="#a">AWS-24</a> and more' }]
        });

        const cell = firstCellOf(2);
        expect(cell.children).toHaveLength(1);
        expect(cell.firstElementChild.className).toBe('opengridjs-cell-content');
        expect(cell.textContent).toBe('see AWS-24 and more');
    });

    test('the wrapper is used with dynamic row heights too', () => {
        new OpenGrid('cells', [{ id: 1, note: 'x' }], 300, {
            dynamicRowHeight: true,
            columnHeaderNames: [{ columnName: 'id' }, { columnName: 'note', format: () => '<b>a</b> b <code>c</code>' }]
        });

        expect(firstCellOf(2).querySelector('.opengridjs-cell-content').innerHTML).toBe('<b>a</b> b <code>c</code>');
    });

    test('updated values keep the wrapper', () => {
        const grid = new OpenGrid('cells', [{ id: 1, name: 'Old' }], 300);

        grid.updateRecordData({ id: 1, name: 'New' }, { animate: false });

        const cell = firstCellOf(2);
        expect(cell.children).toHaveLength(1);
        expect(cell.querySelector('.opengridjs-cell-content').textContent).toBe('New');
    });
});
