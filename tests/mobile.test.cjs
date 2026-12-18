const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function element(text = '') {
    const el = {textContent: text, id: '', attributes: {}, dataset: {}, children: [], listeners: {}, value: '', colSpan: 1,
        style: {setProperty(key, value) { this[key] = value; }},
        classList: {add() {}},
        hasAttribute(key) { return key in this.attributes; },
        getAttribute(key) { return this.attributes[key] ?? null; },
        setAttribute(key, value) { this.attributes[key] = value; },
        toggleAttribute(key, value) { if (value) this.attributes[key] = ''; else delete this.attributes[key]; },
        appendChild(child) { this.children.push(child); },
        insertBefore(child, before) { this.children.splice(this.children.indexOf(before), 0, child); },
        addEventListener(key, handler) { this.listeners[key] = handler; },
        showPopover() {},
        matches() { return false; }};
    if (text === 'select') el.options = el.children;
    return el;
}

function table(labels, values) {
    const headers = labels.map(element);
    const cells = values.map(element);
    const row = {cells};
    const t = {tHead: {rows: [{cells: headers}]}, tBodies: [{rows: [row]}], rows: [{cells: headers}, row], dataset: {}};
    t.parentElement = element();
    t.parentElement.children.push(t);
    return t;
}

function runMobile(records, periods, tabs = [], bar = null, sheets = [], previews = []) {
    const handlers = {};
    const root = element();
    const document = {documentElement: root, activeElement: null, createElement: element,
        addEventListener(name, fn) { handlers[name] = fn; },
        querySelector(selector) { return selector === '.mobile-bar' ? bar : null; },
        querySelectorAll(selector) {
            if (selector.includes('.form-preview')) return previews.filter(p => !('ready' in p.dataset));
            if (selector === '.mobile-sheet') return sheets;
            if (selector.includes('data-mobile="records"')) return records.filter(t => !('mobileReady' in t.dataset));
            if (selector.includes('data-mobile="periods"')) return periods.filter(t => !('mobileReady' in t.dataset));
            if (selector === '.tabs > [role="tablist"]') return tabs;
            return [];
        }};
    const window = {scrollY: 0, matchMedia: () => ({matches: true, addEventListener() {}}), addEventListener() {}};
    vm.runInNewContext(fs.readFileSync(require.resolve('../core/js/mobile.js'), 'utf8'), {
        document, window, location: {hash: ''}, innerHeight: 844, innerWidth: 390, requestAnimationFrame: fn => fn(),
        MutationObserver: class {observe() {}}
    });
    return {handlers, root, window};
}

test('mobile records keep cell content and associate values with table headers', () => {
    const t = table(['Позиция', 'Количество', 'Действия'], ['Колодки', '2 шт.', 'Изменить']);
    runMobile([t], []);
    assert.equal(t.tBodies[0].rows[0].cells[1].dataset.label, 'Количество');
    assert.equal(t.tBodies[0].rows[0].cells[1].attributes.headers, t.tHead.rows[0].cells[1].id);
    assert.equal(t.tBodies[0].rows[0].cells[2].dataset.mobileActions, '');
    assert.equal(t.tBodies[0].rows[0].cells[0].textContent, 'Колодки');
    assert.equal(t.dataset.mobileReady, '');
});

test('mobile records label footer totals by their column despite a spanning caption', () => {
    const t = table(['Машина', 'Дата', 'Расходы', 'Выручка', 'Маржа'], ['Elf', '01.11', '10', '20', '10']);
    const caption = element('Итого');
    caption.colSpan = 2;
    t.tFoot = {rows: [{cells: [caption, element('10'), element('20'), element('10')]}]};
    runMobile([t], []);
    const totals = t.tFoot.rows[0].cells;
    assert.equal(caption.dataset.label, undefined);
    assert.deepEqual(totals.slice(1).map(cell => cell.dataset.label), ['Расходы', 'Выручка', 'Маржа']);
});

test('period selector starts with totals and offers each month and the full matrix', () => {
    const t = table(['Статья', 'Октябрь', 'Ноябрь', 'Итого'], ['Расход', '10', '20', '30']);
    runMobile([], [t]);
    const select = t.parentElement.children[0].children[1];
    assert.equal(select.value, '3');
    assert.equal(t.rows[1].cells[2].hasAttribute('data-mobile-hidden'), true);
    assert.equal(t.rows[1].cells[3].hasAttribute('data-mobile-hidden'), false);
    select.value = '2';
    select.listeners.change();
    assert.equal(t.rows[1].cells[1].hasAttribute('data-mobile-hidden'), true);
    assert.equal(t.rows[1].cells[2].hasAttribute('data-mobile-hidden'), false);
    assert.equal(t.rows[1].cells[3].hasAttribute('data-mobile-hidden'), true);
    select.value = 'all';
    select.listeners.change();
    assert.ok(t.rows[1].cells.every(cell => !cell.hasAttribute('data-mobile-hidden')));
});

test('period groups restore their original colspan when all months are shown', () => {
    const t = table(['Статья', 'Октябрь', 'Ноябрь', 'Итого'], ['Расход', '10', '20', '30']);
    const group = element('Расходы');
    group.colSpan = 4;
    t.rows.push({cells: [group]});
    runMobile([], [t]);
    const select = t.parentElement.children[0].children[1];
    assert.equal(group.colSpan, 2);
    select.value = 'all';
    select.listeners.change();
    assert.equal(group.colSpan, 4);
});

test('repeated HTMX setup does not duplicate month controls', () => {
    const t = table(['Статья', 'Октябрь', 'Итого'], ['Расход', '10', '10']);
    const {handlers} = runMobile([], [t]);
    handlers['htmx:afterSwap']();
    handlers['page:swapped']();
    assert.equal(t.parentElement.children.length, 2);
});

test('action menu near the left edge is positioned inside the viewport', () => {
    const handlers = {};
    const content = {style: {}, offsetWidth: 256, offsetHeight: 180};
    const trigger = {getBoundingClientRect: () => ({left: 16, right: 96, top: 100, bottom: 144})};
    const menu = {open: true, matches: () => true, querySelector: s => s === 'summary' ? trigger : content};
    const document = {addEventListener: (type, fn) => { handlers[type] = fn; }, querySelectorAll: () => [menu]};
    vm.runInNewContext(fs.readFileSync(require.resolve('../core/js/actions.js'), 'utf8'), {
        document, window: {addEventListener() {}}, innerWidth: 390, innerHeight: 844
    });
    handlers.toggle({target: menu});
    assert.equal(content.style.left, '8px');
    assert.equal(content.style.position, 'fixed');
    assert.equal(content.style.top, '152px');
});

test('mobile labels distinguish identical headings and retain header associations', () => {
    const t = table(['Статья', 'Факт', 'Факт'], ['Итого', '100', '150']);
    const headers = t.tHead.rows[0].cells;
    headers[1].dataset.mobileLabel = 'Расходы · факт';
    headers[2].dataset.mobileLabel = 'Выручка · факт';
    runMobile([t], []);
    const cells = t.tBodies[0].rows[0].cells;
    assert.equal(cells[1].dataset.label, 'Расходы · факт');
    assert.equal(cells[2].dataset.label, 'Выручка · факт');
    assert.equal(cells[2].attributes.headers, headers[2].id);
    assert.equal(headers[2].textContent, 'Факт');
});

test('section selector keeps the selected tab and activates the original buttons after swaps', () => {
    const list = element();
    list.parentElement = {dataset: {mobileSections: 'Раздел'}};
    const buttons = ['Основное', 'Документы  3'].map(element);
    buttons.forEach((button, index) => {
        button.id = 'tab-' + index;
        button.querySelector = () => null;
        button.setAttribute('aria-selected', String(index === 1));
    });
    let clicks = 0;
    buttons[0].click = () => clicks++;
    list.querySelectorAll = () => buttons;
    list.before = select => {
        select.classList.contains = name => select.className.split(' ').includes(name);
        list.previousElementSibling = select;
    };
    const {handlers} = runMobile([], [], [list]);
    const select = list.previousElementSibling;
    assert.equal(select.getAttribute('aria-label'), 'Раздел');
    assert.equal(select.getAttribute('data-navigation-ignore-dirty'), '');
    assert.equal(select.selectedIndex, 1);
    assert.equal(select.options[1].textContent, 'Документы 3');
    handlers['htmx:afterSettle']();
    assert.equal(list.previousElementSibling, select);
    select.selectedIndex = 0;
    select.listeners.change();
    assert.equal(clicks, 1);
});

test('mobile bar follows the heading until it clears the viewport', () => {
    const bar = element();
    bar.offsetHeight = 56;
    const {window, handlers} = runMobile([], [], [], bar);
    assert.equal(bar.hasAttribute('data-pinned'), false);
    window.scrollY = 60;
    handlers['page:swapped']();
    assert.equal(bar.hasAttribute('data-pinned'), true);
    window.scrollY = 0;
    handlers['page:swapped']();
    assert.equal(bar.hasAttribute('data-pinned'), false);
});

test('brand layout keeps the logo visible independently of scrolling', () => {
    const bar = element();
    bar.dataset.layout = 'brand';
    bar.offsetHeight = 56;
    const {window, handlers} = runMobile([], [], [], bar);
    window.scrollY = 80;
    handlers['page:swapped']();
    assert.equal(bar.hasAttribute('data-pinned'), false);
    assert.equal(bar.style['--bar-offset'], undefined);
});

test('mobile sheets initialize after a swap and close on action', () => {
    const sheets = [];
    const {handlers} = runMobile([], [], [], null, sheets);
    const sheet = element();
    sheets.push(sheet);
    handlers['htmx:afterSwap']();
    handlers['htmx:afterSettle']();
    assert.equal(sheet.hasAttribute('popover'), true);
    let closed = false;
    sheet.matches = selector => selector === ':popover-open';
    sheet.hidePopover = () => { closed = true; };
    const button = {closest: selector => selector === '.mobile-sheet[popover]' ? sheet : null};
    handlers.click({target: {closest: selector => selector.includes('.mobile-sheet button') ? button : null}});
    assert.equal(closed, true);
});

test('previews reveal the existing fields for editing, restored drafts and validation', () => {
    for (const event of ['click', 'input', 'invalid']) {
        const form = element();
        const button = element();
        const preview = element();
        preview.parentElement = form;
        preview.querySelector = () => button;
        form.querySelector = () => null;
        const {handlers} = runMobile([], [], [], null, [], [preview]);
        assert.equal(preview.dataset.ready, '');
        const listener = button.listeners.click;
        handlers['htmx:afterSettle']();
        assert.equal(button.listeners.click, listener);
        assert.ok(!preview.hidden);
        (event === 'click' ? button : form).listeners[event]();
        assert.equal(preview.hidden, true);
    }
});

test('tabs realign when the list narrows and preserve manual scrolling at the same width', () => {
    const list = element();
    const active = element('Сводка');
    list.parentElement = element();
    list.clientWidth = 390;
    list.scrollLeft = 0;
    list.querySelector = () => active;
    list.getBoundingClientRect = () => ({left: 16});
    active.getBoundingClientRect = () => ({left: 19 - list.scrollLeft});
    active.offsetWidth = 72;
    const {handlers} = runMobile([], [], [list]);
    list.scrollLeft = 22;
    handlers['htmx:afterSettle']();
    assert.equal(list.scrollLeft, 22);
    list.clientWidth = 288;
    handlers['htmx:afterSettle']();
    assert.equal(list.scrollLeft, 0);
});
