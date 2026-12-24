import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateOrder, summarize, money, scenario, filterItems, shippingText } from '../docs/order.js';

const materials = new URL('../docs/materials/', import.meta.url);
const order = JSON.parse(readFileSync(new URL('order.json', materials), 'utf8'));

test('Сверка с заявкой № 853933 и контрольной суммой в копейках', () => {
  assert.equal(validateOrder(order).number, '853933');
  assert.deepEqual(summarize(order.items), { all: 10, matched: 9, pending: 1, unavailable: 0, total: 13178600 });
  assert.equal(order.payer.inn, '0000000000');
  assert.equal(order.payer.kpp, '000000000');
});

test('Каждая сумма равна количеству, умноженному на цену', () => {
  const sums = order.items.map(row => row.lineTotalKopecks);
  assert.deepEqual(sums, [1630400, 2896000, 492000, 455000, 588000, 371000, 152000, 4870000, 1724200, null]);
  for (const row of order.items.slice(0, 9)) assert.equal(row.quantity * row.unitPriceKopecks, row.lineTotalKopecks);
});

test('Неизвестная сумма отличается от нулевой, копейки не теряются', () => {
  const plain = value => money(value).replace(/\s/g, ' ');
  assert.equal(plain(null), '—');
  assert.equal(plain(0), '0 ₽');
  assert.equal(plain(1010), '10,10 ₽');
  assert.equal(plain(123456), '1 234,56 ₽');
  assert.equal(plain(13178600), '131 786 ₽');
  assert.equal(summarize([]).total, null);
  assert.equal(summarize([{ status: 'matched', lineTotalKopecks: 0 }]).total, 0);
});

test('Позиция 10 не попадает в сумму и показана без цены', () => {
  const [last] = filterItems(order.items, 'pending', '');
  assert.equal(last.id, 10);
  assert.equal(last.quantity, 4);
  assert.equal(last.supplierName, null);
  assert.equal(last.unitPriceKopecks, null);
  assert.equal(last.shippingEta, null);
  assert.equal(summarize([last]).total, null);
  assert.equal(summarize(order.items.slice(0, 9)).total, summarize(order.items).total);
});

test('Ранняя стадия скрывает предложения, оплату и счёт, исходные данные сохранены', () => {
  const before = structuredClone(order);
  const { items, counts, payment, invoice } = scenario(order, 'creation');
  assert.equal(scenario(order, 'creation').stage.title, 'Создание заявки');
  assert.deepEqual(counts, { all: 10, matched: 0, pending: 10, unavailable: 0, total: null });
  assert.ok(items.every(i => !i.supplierName && !i.supplierSku && !i.shippingEta &&
    i.unitPriceKopecks === null && i.lineTotalKopecks === null));
  assert.equal(payment, 'none');
  assert.equal(invoice, null);
  assert.deepEqual(order, before);
});

test('При согласовании виден ответ поставщика об отсутствии позиции № 10', () => {
  const review = scenario(order, 'review');
  assert.equal(review.counts.all, 10);
  assert.equal(review.counts.pending, 0);
  assert.equal(review.counts.unavailable, 1);
  const items = filterItems(review.items, 'unavailable', 'Тройник');
  assert.equal(items.length, 1);
  assert.equal(items[0].id, 10);
  assert.equal(items[0].lineTotalKopecks, null);
  assert.equal(order.items[9].status, 'pending');
});

test('Отгрузка включает только девять согласованных позиций и исключает отсутствующий товар из поиска', () => {
  const shipping = scenario(order, 'shipping');
  assert.deepEqual(shipping.items.map(item => item.id), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(shipping.counts, { all: 9, matched: 9, pending: 0, unavailable: 0, total: 13178600 });
  assert.deepEqual(filterItems(shipping.items, 'all', 'DN160/110'), []);
  assert.equal(scenario(order, 'matching').items.length, 10);
});

test('В отгрузку не попадут отсутствующие товары в начале, середине и конце списка', () => {
  const absent = id => ({ ...order.items[9], id, status: 'unavailable' });
  const items = [absent(57), ...order.items.slice(0, 4), absent(86), ...order.items.slice(4), absent(29)];
  const example = validateOrder({ ...order, items, totalCount: items.length });
  const review = scenario(example, 'review');
  assert.equal(review.counts.unavailable, 4);
  const shipping = scenario(example, 'shipping');
  assert.deepEqual(shipping.items, order.items.slice(0, 9));
  assert.equal(shipping.counts.total, order.totalKopecks);
  assert.equal(shipping.items.some(item => item.status !== 'matched'), false);
  assert.equal(filterItems(shipping.items, 'all', 'DN160/110').length, 0);
});

test('Отгрузка отбирает товары по статусу, даже если доступен только последний товар', () => {
  const items = order.items.map(row => ({ ...order.items[9], id: row.id, status: 'unavailable' }));
  const empty = validateOrder({ ...order, processedCount: 0, totalKopecks: 0, items });
  const shipment = scenario(empty, 'shipping');
  assert.deepEqual(shipment.items, []);
  assert.equal(shipment.counts.total, null);
  assert.equal(shipment.invoice, null);
  assert.equal(shipment.payment, 'none');

  const available = { ...order.items[0], id: 10 };
  const lastOnly = validateOrder({ ...order, processedCount: 1, totalKopecks: available.lineTotalKopecks,
    items: [...items.slice(0, -1), available] });
  assert.deepEqual(scenario(lastOnly, 'shipping').items, [available]);
});

test('Отображение разных этапов не меняет состав выставленного счёта', () => {
  const matching = scenario(order, 'matching');
  const review = scenario(order, 'review');
  const shipping = scenario(order, 'shipping');
  assert.equal(matching.payment, 'unpaid');
  assert.equal(review.payment, 'unpaid');
  assert.equal(shipping.payment, 'paid');
  assert.deepEqual(review.items.filter(i => i.status === 'matched'), shipping.items);
  assert.equal(shipping.invoice.number, 'DEMO-853933');
  assert.equal(shipping.counts.total, matching.counts.total);
  assert.equal(review.counts.total, matching.counts.total);
  assert.equal(order.paymentStatus, 'unpaid');
  assert.throws(() => scenario(order, 'missing'));
});

test('Счёт доступен в каталоге материалов и имеет сигнатуру PDF', () => {
  const file = readFileSync(new URL(order.invoice.filename, materials));
  assert.equal(file.subarray(0, 5).toString(), '%PDF-');
  assert.ok(file.subarray(-10).toString().includes('%%EOF'));
});

test('Поиск по двум названиям и артикулу совмещается с фильтром', () => {
  const ids = (term, status = 'all') => filterItems(order.items, status, term).map(item => item.id);
  assert.deepEqual(ids('  ТРУБА   нпвх '), [1, 2]);
  assert.deepEqual(ids('sinikon'), [1]);
  assert.deepEqual(ids('demo-008'), [8]);
  assert.deepEqual(ids('тройник'), [5, 10]);
  assert.deepEqual(ids('тройник', 'matched'), [5]);
  assert.deepEqual(ids('тройник', 'pending'), [10]);
  assert.deepEqual(ids('demo-008', 'pending'), []);
  assert.deepEqual(ids('<script>'), []);
  assert.equal(ids('  ').length, 10);
});

test('Оба срока отгрузки сохраняют условие оплаты, неизвестные сроки не выдумываются', () => {
  assert.deepEqual(shippingText(order.items[0].shippingEta), ['2–3 раб. дня', 'после оплаты']);
  assert.deepEqual(shippingText(order.items[8].shippingEta), ['5–7 раб. дней', 'после оплаты']);
  assert.deepEqual(shippingText(null), ['Уточняется', '']);
  assert.deepEqual(shippingText('Самовывоз сегодня'), ['Самовывоз сегодня', '']);
});

test('При расхождениях данных заявка не проходит проверку', () => {
  for (const change of [
    o => { o.items[0].quantity = -1; },
    o => { o.items[0].lineTotalKopecks += 1; },
    o => { o.items[0].unitPriceKopecks = null; },
    o => { o.items[9].unitPriceKopecks = 0; },
    o => { o.items[5].id = 1; },
    o => { o.items[2].status = 'unknown'; },
    o => { o.processedCount = 10; },
    o => { o.totalCount = 11; },
    o => { o.totalKopecks += 10; },
    o => { o.invoice.filename = '../other.pdf'; },
    o => { o.items = []; },
  ]) {
    const broken = structuredClone(order);
    change(broken);
    assert.throws(() => validateOrder(broken), /Некорректные данные/);
  }
});
