import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scenario } from '../docs/order.js';
import { initialReview, transition, restoreFlow, offerKey } from '../docs/workflow.js';

const order = JSON.parse(readFileSync(new URL('../docs/materials/order.json', import.meta.url), 'utf8'));
const approve = { type: 'approve', version: 1, total: order.totalKopecks, confirmed: true };
const request = { type: 'request', version: 1, comment: '  Уточните сроки  ', ids: [1, 8, 10] };
const next = (state, event) => transition(order, state, event);

test('Подтверждение ведёт к ожиданию оплаты, отгрузка возможна только после оплаты', () => {
  const waiting = next(initialReview, approve);
  assert.equal(waiting.id, 'payment');
  assert.equal(scenario(order, waiting.id).payment, 'unpaid');
  assert.throws(() => next(waiting, approve));
  assert.throws(() => next(waiting, request));
  assert.throws(() => next(initialReview, { type: 'paid' }));
  const shipment = next(waiting, { type: 'paid' });
  assert.equal(shipment.id, 'shipping');
  assert.equal(scenario(order, shipment.id).counts.all, 9);
  assert.throws(() => next(shipment, { type: 'paid' }));
});

test('Запрещено согласовать без отметки, с другой суммой, версией или пустым счётом', () => {
  for (const change of [{ confirmed: false }, { confirmed: 'yes' }, { total: 0 }, { version: 0 }]) {
    assert.throws(() => next(initialReview, { ...approve, ...change }));
  }
  const empty = { ...order, items: [order.items.at(-1)], totalKopecks: 0 };
  assert.throws(() => transition(empty, initialReview, { ...approve, total: null }));
});

test('Запрос требует непустой текст и корректные уникальные идентификаторы', () => {
  for (const invalid of [{ comment: '  \n' }, { comment: 'a'.repeat(501) }, { ids: [1, 1] }, { ids: [99] }, { ids: ['1'] }]) {
    assert.throws(() => next(initialReview, { ...request, ...invalid }));
  }
  const all = next(initialReview, { ...request, ids: [], comment: 'a'.repeat(500) });
  assert.equal(next(all, { type: 'reply' }).clarified.length, order.processedCount);
});

test('Запрос блокирует старый счёт и повторные действия до ответа менеджера', () => {
  const revision = next(initialReview, request);
  assert.equal(revision.id, 'revision');
  assert.deepEqual(revision.request, { comment: 'Уточните сроки', ids: [1, 8, 10] });
  assert.equal(scenario(order, revision.id).invoice, null);
  for (const event of [request, approve, { type: 'paid' }]) assert.throws(() => next(revision, event));
});

test('Уточняются только выбранные доступные товары, прежняя версия не согласуется', () => {
  const revised = next(next(initialReview, request), { type: 'reply' });
  assert.equal(revised.id, 'review');
  assert.equal(revised.version, 2);
  assert.deepEqual(revised.clarified, [1, 8]);
  const view = scenario(order, revised.id, revised.clarified);
  assert.equal(view.items[0].shippingEta, '2 рабочих дня после оплаты');
  assert.equal(view.items[7].shippingEta, '5 рабочих дней после оплаты');
  assert.equal(view.items[1].shippingEta, order.items[1].shippingEta);
  assert.equal(view.counts.total, order.totalKopecks);
  assert.equal(view.invoice.number, order.invoice.number);
  assert.throws(() => next(revised, approve));
  const waiting = next(revised, { ...approve, version: 2 });
  assert.equal(waiting.id, 'payment');
  assert.deepEqual(waiting.clarified, [1, 8]);
  const repeat = next(revised, { ...request, version: 2, ids: [10] });
  assert.equal(next(repeat, { type: 'reply' }).version, 3);
});

test('Восстанавливается только корректное решение для этой заявки и её состава', () => {
  const state = next(initialReview, request);
  const raw = JSON.stringify({ ...state, offer: offerKey(order) });
  assert.deepEqual(restoreFlow(order, raw), state);
  assert.equal(restoreFlow({ ...order, number: '123' }, raw), null);
  assert.equal(restoreFlow({ ...order, items: order.items.slice(1) }, raw), null);
  for (const invalid of ['{', null, raw.replace('revision', 'bad'), raw.replace('Уточните сроки', ' ')]) {
    assert.equal(restoreFlow(order, invalid), null);
  }
});
