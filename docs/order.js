// Денежные значения остаются целыми копейками до вывода на экран.
const rubles = new Intl.NumberFormat('ru-RU', {
  style: 'currency', currency: 'RUB', minimumFractionDigits: 0, maximumFractionDigits: 2,
});
const fractional = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB' });

export function money(kopecks) {
  if (kopecks == null) return '—';
  return (kopecks % 100 ? fractional : rubles).format(kopecks / 100);
}

// Только предложение со статусом matched участвует в расчёте и отгрузке.
const isMatched = item => item.status === 'matched';

export function summarize(items) {
  const matched = items.filter(isMatched);
  return {
    all: items.length,
    matched: matched.length,
    pending: items.filter(item => item.status === 'pending').length,
    unavailable: items.filter(item => item.status === 'unavailable').length,
    total: matched.length ? matched.reduce((sum, item) => sum + item.lineTotalKopecks, 0) : null,
  };
}

function requireValid(condition) {
  if (!condition) throw new Error('Некорректные данные заявки');
}

const hasText = value => typeof value === 'string' && value.trim().length > 0;
const isAmount = value => Number.isSafeInteger(value) && value >= 0;

export function validateOrder(order) {
  const { items, payer, invoice } = order;
  requireValid(hasText(order.number) && order.currency === 'RUB' && order.paymentStatus === 'unpaid');
  requireValid([payer.name, payer.inn, payer.kpp, payer.email, payer.address, invoice.number].every(hasText));
  requireValid(invoice.filename === 'invoice-demo.pdf' && invoice.isTraining === true && payer.isFictional === true);
  requireValid(Array.isArray(items) && items.length > 0 && new Set(items.map(i => i.id)).size === items.length);
  for (const item of items) {
    requireValid(Number.isSafeInteger(item.id) && item.id > 0 && hasText(item.clientName) && hasText(item.unit));
    requireValid(Number.isSafeInteger(item.quantity) && item.quantity > 0);
    if (isMatched(item)) {
      requireValid(hasText(item.supplierName) && isAmount(item.unitPriceKopecks) && isAmount(item.lineTotalKopecks));
      requireValid(item.quantity * item.unitPriceKopecks === item.lineTotalKopecks);
      requireValid(item.shippingEta == null || hasText(item.shippingEta));
    } else {
      requireValid(['pending', 'unavailable'].includes(item.status) && item.unitPriceKopecks === null &&
        item.lineTotalKopecks === null && item.supplierName === null);
    }
  }
  const { all, matched, total } = summarize(items);
  requireValid(order.processedCount === matched && order.totalCount === all &&
    isAmount(order.totalKopecks) && (total ?? 0) === order.totalKopecks);
  return order;
}

export const stages = [
  { id: 'creation', label: 'Создание', title: 'Создание заявки', hint: 'Оформление списка товаров' },
  { id: 'matching', label: 'Подбор товаров', title: 'Подбор товаров', hint: 'Исходная заявка' },
  { id: 'review', label: 'Согласование', title: 'Согласование предложения', hint: 'Нужно ваше подтверждение' },
  { id: 'revision', label: 'Доработка', title: 'На доработке', hint: 'Менеджер проверяет запрос' },
  { id: 'payment', label: 'Согласовано', title: 'Ожидание оплаты', hint: 'Предложение согласовано' },
  { id: 'shipping', label: 'Отгрузка', title: 'Подготовка к отгрузке', hint: 'Счёт оплачен' },
];

// Ранний снимок заявки не должен раскрывать будущие цены, сроки или артикулы.
function withoutOffer({ id, clientName, quantity, unit }) {
  return {
    id, clientName, quantity, unit, status: 'pending', supplierName: null,
    supplierSku: null, unitPriceKopecks: null, lineTotalKopecks: null, shippingEta: null,
  };
}

export function scenario(order, id, clarified = []) {
  const stage = stages.find(step => step.id === id);
  if (!stage) throw new Error('Неизвестный сценарий');
  let items = order.items;
  if (id === 'creation') items = order.items.map(withoutOffer);
  if (['review', 'revision', 'payment', 'shipping'].includes(id)) {
    const proposal = order.items.map(item => {
      if (item.status === 'pending') return { ...item, status: 'unavailable' };
      if (!isMatched(item) || !clarified.includes(item.id)) return item;
      // В демо менеджер подтверждает раннюю границу срока. Цены в PDF сохраняются.
      const eta = item.shippingEta?.replace(/^(2|5)-\d+ рабочих (дня|дней)/, '$1 рабочих $2');
      return { ...item, shippingEta: eta };
    });
    items = id === 'shipping' ? proposal.filter(isMatched) : proposal;
  }
  const counts = summarize(items);
  const payment = !counts.matched ? 'none' : id === 'shipping' ? 'paid' : order.paymentStatus;
  const invoice = counts.matched && id !== 'revision' ? order.invoice : null;
  return { stage, items, counts, payment, invoice };
}

const normalize = text => text.toLowerCase().replaceAll('ё', 'е').trim().replace(/\s+/g, ' ');

export function filterItems(items, filter, query) {
  const term = normalize(query);
  return items.filter(item => (filter === 'all' || item.status === filter) &&
    [item.clientName, item.supplierName, item.supplierSku].some(name => name && normalize(name).includes(term)));
}

export function shippingText(eta) {
  if (!eta) return ['Уточняется', ''];
  const match = /^(\d+)(?:-(\d+))? рабочих (?:дня|дней) после оплаты$/.exec(eta);
  if (!match) return [eta, ''];
  const days = match[2] ? `${match[1]}–${match[2]}` : match[1];
  return [`${days} раб. ${eta.includes('дней') ? 'дней' : 'дня'}`, 'после оплаты'];
}
