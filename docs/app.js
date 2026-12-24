import { validateOrder, stages, scenario, filterItems, money, shippingText } from './order.js';
import { setupReview } from './review.js';
import { DEMO_MODE, demoOptions } from './demo.js';
import { setupContact } from './contact.js';

const $ = selector => document.querySelector(selector);
const filters = [...document.querySelectorAll('[data-filter]')];
const check = '<svg class="icon" aria-hidden="true"><use href="./assets/icons.svg#check"/></svg>';
const paymentLabels = { none: 'Нет счёта', unpaid: 'Не оплачено', paid: 'Оплачено' };
let order;
let view;
let decisions;
let contact;
let filter = 'all';

function showCompany(payer) {
  $('#company-name').textContent = $('#payer').textContent = payer.name;
  $('#payer-note').textContent = payer.note;
  const fields = [['ИНН', payer.inn], ['КПП', payer.kpp], ['Адрес', payer.address], ['Эл. почта', payer.email]];
  const list = $('#fields');
  list.replaceChildren();
  for (const [label, value] of fields) {
    const term = document.createElement('dt');
    const description = document.createElement('dd');
    term.textContent = label;
    description.textContent = value;
    list.append(term, description);
  }
  const lines = fields.map(([label, value]) => `${label} ${value}`);
  $('#copy-details').onclick = () => copy([payer.name, ...lines].join('\n'), 'Реквизиты скопированы', $('#details-status'));
  $('#company').hidden = false;
}

const timers = new Map();
async function copy(value, message, target) {
  clearTimeout(timers.get(target));
  try {
    await navigator.clipboard.writeText(value);
    target.textContent = message;
  } catch {
    target.textContent = 'Буфер обмена недоступен. Выделите текст и скопируйте вручную.';
  }
  timers.set(target, setTimeout(() => { target.textContent = ''; }, 3000));
}

const plural = new Intl.PluralRules('ru-RU');
function positions(number) {
  const forms = { one: 'позицию', few: 'позиции', many: 'позиций' };
  return `${number} ${forms[plural.select(number)]}`;
}

function showProgress({ stage, counts }) {
  const { matched, all } = counts;
  const notes = {
    creation: ['Оформляем заявку по вашему списку. Затем начнём подбор товаров у поставщиков.', 'Пока от вас ничего не требуется.'],
    matching: [`Подобрано ${matched} из ${all} позиций. Уточняем цены и сроки отгрузки у поставщиков.`, 'Пока от вас ничего не требуется.'],
    review: [`В наличии ${matched} из ${all} позиций. Проверьте цены и сроки отгрузки.`, ''],
    revision: ['Менеджер рассматривает ваш запрос.', 'Дождитесь обновлённого предложения.'],
    payment: ['Предложение согласовано. После оплаты начнём собирать товары.', DEMO_MODE ? 'В демо оплачивать счёт не нужно.' : ''],
    shipping: [`Собираем ${positions(matched)} по оплаченному счёту. Сроки отгрузки указаны ниже.`, 'От вас ничего не требуется.'],
  };
  $('#stage-title').textContent = stage.title;
  const [description, action] = notes[stage.id];
  const noStock = !matched && ['review', 'payment', 'shipping'].includes(stage.id);
  $('#description').textContent = noStock ? 'В наличии нет товаров из вашей заявки.' : description;
  $('#action').textContent = noStock ? 'Свяжитесь с менеджером для подбора замены.' : action;
  // Доработка — часть согласования. Оплата отражается отдельно от обработки.
  const path = stages.filter(step => !['revision', 'payment'].includes(step.id));
  const reviewIndex = path.findIndex(step => step.id === 'review');
  if (['revision', 'payment'].includes(stage.id)) path[reviewIndex] = stage;
  const current = path.indexOf(stage);
  $('.steps').replaceChildren(...path.map((step, index) => {
    const li = document.createElement('li');
    const done = index < current || step.id === 'payment';
    if (done) li.className = 'done';
    if (index === current && !done) li.setAttribute('aria-current', 'step');
    const label = step.id === 'matching' ? 'Подбор<span class="wide"> товаров</span>' : step.label;
    li.innerHTML = `<span class="marker">${done ? check : ''}</span><span>${label}</span>`;
    if (done) li.setAttribute('aria-label', step.label + ' — завершено');
    return li;
  }));
}

function showInvoice({ stage, counts, payment, invoice }) {
  const { total, matched, all } = counts;
  const fixed = !['creation', 'matching'].includes(stage.id);
  const revising = stage.id === 'revision';
  $('#obsolete').hidden = !revising;
  $('#sum-title').textContent = revising ? 'Прежняя сумма' : fixed ? 'Сумма по счёту' : 'Сумма по заявке';
  $('#payment').textContent = paymentLabels[payment];
  $('#payment').dataset.status = payment;
  $('#amount').textContent = money(total);
  $('#document').hidden = !invoice;
  $('#no-invoice').hidden = Boolean(invoice);
  if (!invoice) {
    $('#total-note').textContent = fixed ? 'Нет товаров для выставления счёта.' : 'Сумму рассчитаем, когда подберём товары.';
    if (revising) $('#total-note').textContent = 'Сумма может измениться после доработки.';
    $('#no-invoice').hidden = fixed;
    $('#download').removeAttribute('href');
    return;
  }
  const totals = {
    matching: `За ${matched} из ${all} позиций. Сумма может измениться.`,
    review: `В счёт включено ${matched} из ${all} позиций.`,
    payment: `Согласовано ${matched} из ${all} позиций.`,
    shipping: `Счёт № ${invoice.number} оплачен полностью.`,
  };
  $('#total-note').textContent = totals[stage.id];
  // В исходном JSON путь задан от корня домена. Pages может работать в подпапке.
  $('#download').href = './materials/' + invoice.filename;
  $('#download').download = invoice.filename;
  $('#download').title = 'Счёт № ' + invoice.number;
  $('#invoice-note').textContent = fixed && stage.id !== 'payment'
    ? 'На дату выставления счёта · Не для оплаты'
    : `№ ${invoice.number} · Учебный счёт, не для оплаты`;
}

function productName(name) {
  return name.replace(/(\d) (мм|м)(?=\s|,|$)/g, '$1\u00a0$2');
}

function itemRow(item) {
  const row = $('#row').content.firstElementChild.cloneNode(true);
  const cell = selector => row.querySelector(selector);
  row.classList.add(item.status);
  cell('.position').textContent = item.id;
  cell('.client').textContent = productName(item.clientName);
  cell('.quantity span:last-child').textContent = `${item.quantity} ${item.unit}`;
  cell('.unit-price span:last-child').textContent = money(item.unitPriceKopecks);
  cell('.line-total span:last-child').textContent = money(item.lineTotalKopecks);
  if (item.status === 'pending') {
    cell('.pending-label span').textContent = view.stage.id === 'creation' ? 'Ожидает подбора' : 'В подборе';
    cell('.days').textContent = 'Пока неизвестна';
  } else if (item.status === 'unavailable') {
    cell('.days').textContent = 'Не отгружается';
  } else {
    const [days, after] = shippingText(item.shippingEta);
    cell('.days').textContent = days;
    cell('.after').textContent = after;
    if (decisions.state?.clarified.includes(item.id)) {
      const tag = document.createElement('span');
      tag.className = 'clarified';
      tag.textContent = 'Уточнено';
      cell('.shipment').append(tag);
    }
    cell('.supplier').textContent = productName(item.supplierName);
    cell('.sku').textContent = item.supplierSku;
    // Иллюстрации для девяти учебных артикулов в сетке 3 × 3.
    const picture = Number(/^DEMO-00([1-9])$/.exec(item.supplierSku)?.[1]) - 1;
    if (Number.isInteger(picture)) {
      cell('.image-tile').classList.add('pictured');
      cell('.product').style.backgroundPosition = `${picture % 3 * 50}% ${Math.floor(picture / 3) * 50}%`;
    }
  }
  return row;
}

function renderRows() {
  const items = filterItems(view.items, filter, $('#query').value);
  $('#rows').replaceChildren(...items.map(itemRow));
  $('#empty').hidden = Boolean(items.length);
  const noShipment = view.counts.all === 0;
  $('#empty h3').textContent = noShipment ? 'Нет товаров к отгрузке' : 'Товары не найдены';
  $('#empty p').textContent = noShipment ? 'Ни одной позиции нет в наличии.' : 'Измените запрос или выберите другой статус.';
  $('#reset').hidden = noShipment;
  $('table').hidden = !items.length;
  $('#result-count').textContent = `Показано позиций: ${items.length} из ${view.counts.all}`;
  for (const button of filters) {
    const key = button.dataset.filter;
    button.hidden = ['pending', 'unavailable'].includes(key) && view.counts[key] === 0;
    button.setAttribute('aria-pressed', key === filter);
    button.lastElementChild.textContent = view.counts[key];
  }
}

function clearFilters() {
  filter = 'all';
  $('#query').value = '';
  renderRows();
}

function selectScenario(id = order.processingStage ?? 'matching') {
  view = scenario(order, id, decisions.state?.clarified);
  decisions.render(view);
  buildOptions();
  showProgress(view);
  showInvoice(view);
  const { total, matched } = view.counts;
  const shipping = id === 'shipping';
  $('#products-heading').textContent = shipping ? 'Товары к отгрузке' : 'Позиции заявки';
  $('.filters').hidden = shipping;
  $('.search').hidden = $('.items-footer').hidden = !view.counts.all;
  $('#pending-name').textContent = id === 'creation' ? 'Ожидают' : 'В подборе';
  const notes = {
    creation: 'У всех позиций пока нет цены.',
    matching: 'Позиции без цены не входят в сумму и счёт.',
    review: 'Товары, которых нет в наличии, не входят в счёт.',
    revision: 'До ответа менеджера цены и сроки могут измениться.',
    payment: 'В счёт входят только согласованные товары.',
    shipping: 'В списке только согласованные и оплаченные товары.',
  };
  $('#excluded').textContent = notes[id];
  $('#subtotal').textContent = matched ? `Итого за ${positions(matched)} — ${money(total)}` : 'Сумма пока неизвестна';
  $('#scenarios').classList.toggle('simulated', id !== 'matching');
  clearFilters();
}

function toggleDemo(open) {
  $('#options').hidden = !open;
  $('#scenarios').setAttribute('aria-expanded', open);
}

function buildOptions() {
  if (!DEMO_MODE) return;
  const id = view.stage.id;
  const saved = stages.find(step => step.id === decisions.savedId);
  $('#options').replaceChildren(...demoOptions(id, saved?.id).map(choice => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.id = choice.id;
    button.disabled = choice.disabled;
    const isStage = Boolean(choice.label);
    if (isStage) button.setAttribute('aria-pressed', choice.id === id);
    else button.className = 'demo-event';
    const title = document.createElement('span');
    title.textContent = choice.title;
    button.append(title);
    if (choice.id === 'reset' && choice.disabled) {
      const reason = document.createElement('small');
      reason.textContent = 'Недоступно после согласования';
      title.append(reason);
    } else if (choice.id === saved?.id || choice.id === 'matching') {
      const hint = document.createElement('small');
      hint.textContent = choice.id === saved?.id ? 'Сохранённый этап'
        : `Исходная заявка · ${order.processedCount} из ${order.totalCount}`;
      title.append(hint);
    }
    const icon = choice.disabled ? 'lock' : isStage ? 'check' : choice.id === 'reset' ? 'restart' : 'arrow';
    button.insertAdjacentHTML('beforeend', check.replace('#check', '#' + icon));
    button.onclick = () => {
      toggleDemo(false);
      $('#scenarios').focus();
      if (isStage) return decisions.selectDemo(choice.id);
      if (choice.id === 'reset') {
        if (!confirm('Начать демо заново? Сохранённое решение, запрос и обращения будут удалены.')) return;
        if (decisions.apply({ type: 'reset' })) contact.reset();
        return;
      }
      decisions.apply({ type: choice.id });
    };
    return button;
  }));
}

$('.demo').hidden = !DEMO_MODE;
$('#scenarios').onclick = () => {
  toggleDemo($('#options').hidden);
  $('#options').scrollTop = 0;
};
document.addEventListener('click', event => {
  if (!event.target.closest('.demo')) toggleDemo(false);
});
$('.demo').addEventListener('focusout', event => {
  if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) toggleDemo(false);
});
$('.demo').addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('#options').hidden) {
    toggleDemo(false);
    $('#scenarios').focus();
  }
});
$('#company').onclick = () => $('#details').showModal();
$('#details').onclick = event => {
  if (event.target !== $('#details')) return;
  const { top, right, bottom, left } = event.target.getBoundingClientRect();
  if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
    event.target.close();
  }
};
$('#copy-number').onclick = () => copy(order.number, 'Номер заявки скопирован', $('#toast'));
for (const button of filters) {
  button.onclick = () => {
    filter = button.dataset.filter;
    renderRows();
  };
}
$('#query').oninput = renderRows;
$('#reset').onclick = () => {
  clearFilters();
  $('#query').focus();
};

async function load() {
  $('#loading').hidden = false;
  $('#failure').hidden = true;
  try {
    const response = await fetch('./materials/order.json');
    if (!response.ok) throw new Error('HTTP ' + response.status);
    order = validateOrder(await response.json());
    document.title = `Заявка № ${order.number} · Снаблайн`;
    $('#number').textContent = order.number;
    contact = setupContact(order);
    decisions = setupReview(order, id => {
      toggleDemo(false);
      $('#manager-dialog').close();
      selectScenario(id);
      window.scrollTo(0, 0);
      $('#stage-title').focus({ preventScroll: true });
    });
    selectScenario(decisions.state?.id);
    showCompany(order.payer);
    $('#app').hidden = false;
  } catch {
    $('#failure').hidden = false;
  } finally {
    $('#loading').hidden = true;
  }
}

$('#retry').onclick = load;
load();
