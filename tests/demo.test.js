import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stages } from '../docs/order.js';
import { transition } from '../docs/workflow.js';
import { allowedDemoAction, demoOptions, demoState } from '../docs/demo.js';

const order = JSON.parse(readFileSync(new URL('../docs/materials/order.json', import.meta.url), 'utf8'));

test('Меню содержит шесть этапов и завершает список командой сброса', () => {
  for (const { id } of stages) {
    const choices = demoOptions(id);
    assert.deepEqual(choices.slice(0, 6).map(option => option.id), stages.map(step => step.id));
    assert.ok(choices.every(option => !option.disabled));
    assert.equal(choices.at(-1).id, 'reset');
    assert.equal(choices.some(option => option.id === 'paid'), id === 'payment');
    assert.equal(choices.some(option => option.id === 'reply'), id === 'revision');
  }
});

test('Полный перезапуск демо доступен последним пунктом на каждом сохранённом этапе', () => {
  for (const { id } of stages) {
    const reset = demoOptions(id, id).at(-1);
    assert.equal(reset.id, 'reset');
    assert.equal(reset.disabled, false);
    assert.ok(allowedDemoAction('reset', id, id));
  }
});

test('После подтверждения нельзя вернуться на предыдущий этап или пропустить оплату', () => {
  const options = demoOptions('payment', 'payment');
  assert.deepEqual(options.filter(option => !option.disabled).map(option => option.id), ['payment', 'paid', 'reset']);
  for (const key of ['reply', 'shipping', 'creation', 'matching', 'review', 'revision']) {
    assert.equal(allowedDemoAction(key, 'payment', 'payment'), false);
  }
  assert.ok(allowedDemoAction('paid', 'payment', 'payment'));
});

test('После оплаты нельзя повторить платёж или откатить отгрузку', () => {
  assert.deepEqual(demoOptions('shipping', 'shipping').filter(option => !option.disabled).map(option => option.id), ['shipping', 'reset']);
  assert.equal(allowedDemoAction('paid', 'shipping', 'shipping'), false);
});

test('Прямой просмотр доработки и оплаты допускает соответствующие события', () => {
  const edit = demoState(order, 'revision', null);
  assert.ok(edit.request.comment.length);
  assert.equal(transition(order, edit, { type: 'reply' }).id, 'review');
  const bill = demoState(order, 'payment', null);
  assert.equal(transition(order, bill, { type: 'paid' }).id, 'shipping');
  assert.equal(demoState(order, 'revision', edit), edit);
});
