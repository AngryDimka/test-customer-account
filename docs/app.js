import { validateOrder, stages, scenario, filterItems, money, shippingText } from './order.js';

const $ = selector => document.querySelector(selector);
const filters = [...document.querySelectorAll('[data-filter]')];
const check = '<svg class="icon" aria-hidden="true"><use href="./assets/icons.svg#check"/></svg>';
const paymentLabels = { none: 'Нет счёта', unpaid: 'Не оплачено', paid: 'Оплачено' };
let order;
let view;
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

function showProgress({ stage, counts }) {
  const { matched, all } = counts;
  const notes = {
    creation: ['Оформляем заявку по вашему списку. Затем начнём подбор товаров у поставщиков.', 'Пока от вас ничего не требуется.'],
    matching: [`Подобрано ${matched} из ${all} позиций. Уточняем цену и срок отгрузки по оставшейся позиции.`, 'Пока от вас ничего не требуется.'],
    review: [`Проверьте товары и цены. Согласуйте с менеджером ${matched} позиций.`, 'Оставшуюся позицию подберём отдельно.'],
    shipping: ['Собираем оплаченные товары. По оставшейся позиции продолжаем подбор.', 'От вас ничего не требуется.'],
  };
  $('#stage-title').textContent = stage.title;
  const [description, action] = notes[stage.id];
  $('#description').textContent = description;
  $('#action').textContent = action;
  const current = stages.indexOf(stage);
  $('.steps').replaceChildren(...stages.map((step, index) => {
    const li = document.createElement('li');
    const done = index < current;
    if (done) li.className = 'done';
    if (index === current) li.setAttribute('aria-current', 'step');
    const label = step.id === 'matching' ? 'Подбор<span class="wide"> товаров</span>' : step.label;
    li.innerHTML = `<span class="marker">${done ? check : ''}</span><span>${label}</span>`;
    if (done) li.setAttribute('aria-label', step.label + ' — завершено');
    return li;
  }));
}

function showInvoice({ counts, payment, invoice }) {
  const { total, matched, all, pending } = counts;
  $('#payment').textContent = paymentLabels[payment];
  $('#payment').dataset.status = payment;
  $('#amount').textContent = money(total);
  $('#document').hidden = !invoice;
  $('#no-invoice').hidden = Boolean(invoice);
  if (!invoice) {
    $('#total-note').textContent = 'Сумму рассчитаем, когда подберём товары.';
    $('#download').removeAttribute('href');
    return;
  }
  const note = payment === 'paid' ? 'Остальное в счёт не входит.' : 'Сумма может измениться.';
  $('#total-note').textContent = pending ? `За ${matched} из ${all} позиций. ${note}` : 'Все позиции включены в счёт.';
  // В исходном JSON путь задан от корня домена. Pages может работать в подпапке.
  $('#download').href = './materials/' + invoice.filename;
  $('#download').download = invoice.filename;
  $('#download').title = 'Счёт № ' + invoice.number;
  $('#invoice-note').textContent = payment === 'paid'
    ? 'Учебный счёт до оплаты · Не для платежей'
    : `№ ${invoice.number} · Учебный счёт, не для оплаты`;
}

function productName(name) {
  return name.replace(/(\d) (мм|м)(?=\s|,|$)/g, '$1\u00a0$2');
}

function itemRow(item) {
  const row = $('#row').content.firstElementChild.cloneNode(true);
  const cell = selector => row.querySelector(selector);
  const pending = item.status === 'pending';
  row.classList.toggle('pending', pending);
  cell('.position').textContent = item.id;
  cell('.client').textContent = productName(item.clientName);
  cell('.quantity span:last-child').textContent = `${item.quantity} ${item.unit}`;
  cell('.unit-price span:last-child').textContent = money(item.unitPriceKopecks);
  cell('.line-total span:last-child').textContent = money(item.lineTotalKopecks);
  if (pending) {
    cell('.pending-label span').textContent = view.stage.id === 'creation' ? 'Ожидает подбора' : 'В подборе';
  } else {
    cell('.supplier').textContent = productName(item.supplierName);
    cell('.sku').textContent = item.supplierSku;
    // Иллюстрации для девяти учебных артикулов в сетке 3 × 3.
    const picture = Number(/^DEMO-00([1-9])$/.exec(item.supplierSku)?.[1]) - 1;
    if (Number.isInteger(picture)) {
      cell('.image-tile').classList.add('pictured');
      cell('.product').style.backgroundPosition = `${picture % 3 * 50}% ${Math.floor(picture / 3) * 50}%`;
    }
  }
  const [days, after] = shippingText(pending ? null : item.shippingEta);
  cell('.days').textContent = pending ? 'Пока неизвестна' : days;
  cell('.after').textContent = after;
  return row;
}

function renderRows() {
  const items = filterItems(view.items, filter, $('#query').value);
  $('#rows').replaceChildren(...items.map(itemRow));
  $('#empty').hidden = Boolean(items.length);
  $('table').hidden = !items.length;
  $('#result-count').textContent = `Показано позиций: ${items.length} из ${view.counts.all}`;
  for (const button of filters) {
    const key = button.dataset.filter;
    button.setAttribute('aria-pressed', key === filter);
    button.lastElementChild.textContent = view.counts[key];
  }
}

function clearFilters() {
  filter = 'all';
  $('#query').value = '';
  renderRows();
}

function selectScenario(id) {
  view = scenario(order, id);
  showProgress(view);
  showInvoice(view);
  const { total, matched, pending } = view.counts;
  $('#pending-name').textContent = id === 'creation' ? 'Ожидают' : 'В подборе';
  $('#excluded').textContent = pending ? 'Позиции без цены не входят в сумму и счёт.' : 'Все позиции подобраны.';
  $('#subtotal').textContent = matched ? `Итого по заявке за ${matched} позиций — ${money(total)}` : 'Сумма пока неизвестна';
  for (const button of $('#options').children) {
    button.setAttribute('aria-pressed', button.dataset.id === id);
  }
  $('#scenarios').classList.toggle('simulated', id !== 'matching');
  clearFilters();
}

function toggleDemo(open) {
  $('#options').hidden = !open;
  $('#scenarios').setAttribute('aria-expanded', open);
}

function buildOptions() {
  $('#options').replaceChildren(...stages.map(stage => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.id = stage.id;
    const hint = stage.id === 'matching'
      ? `${stage.hint} · ${order.processedCount} из ${order.totalCount}`
      : stage.hint;
    button.innerHTML = `<span>${stage.title}<small>${hint}</small></span>${check}`;
    button.onclick = () => {
      selectScenario(stage.id);
      toggleDemo(false);
      $('#scenarios').focus();
    };
    return button;
  }));
}

$('#scenarios').onclick = () => toggleDemo($('#options').hidden);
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
    buildOptions();
    selectScenario('matching');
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
