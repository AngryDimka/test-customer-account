import { scenario } from './order.js';

export const initialReview = { id: 'review', version: 1, clarified: [], request: null };

function requireStep(condition) {
  if (!condition) throw new Error('Проверьте этап и данные предложения');
}

function validIds(order, ids) {
  return Array.isArray(ids) && new Set(ids).size === ids.length &&
    ids.every(id => order.items.some(row => row.id === id));
}

function requestData(order, request) {
  const comment = request?.comment;
  requireStep(typeof comment === 'string' && comment.trim().length && comment.length <= 500);
  requireStep(validIds(order, request.ids));
  return { comment: comment.trim(), ids: request.ids };
}

// Каждое решение относится к конкретной версии всего предложения, независимо от поиска.
export function transition(order, state, event) {
  if (event.type === 'reply') {
    requireStep(state.id === 'revision' && state.request);
    const ids = state.request.ids;
    const updated = order.items.filter(item => item.status === 'matched' &&
      (!ids.length || ids.includes(item.id))).map(item => item.id);
    return { ...state, id: 'review', version: state.version + 1,
      clarified: [...new Set([...state.clarified, ...updated])] };
  }
  if (event.type === 'paid') {
    requireStep(state.id === 'payment');
    return { ...state, id: 'shipping' };
  }
  requireStep(state.id === 'review' && state.version === event.version);
  if (event.type === 'request') {
    return { ...state, id: 'revision', request: requestData(order, event) };
  }
  const offer = scenario(order, state.id, state.clarified);
  requireStep(event.type === 'approve' && event.confirmed === true && offer.invoice &&
    offer.counts.total === event.total && offer.counts.total === order.totalKopecks);
  return { ...state, id: 'payment' };
}

export function restoreFlow(order, raw) {
  if (!raw) return null;
  try {
    const { id, version, clarified, request, offer } = JSON.parse(raw);
    if (offer !== offerKey(order)) return null;
    requireStep(['revision', 'review', 'payment', 'shipping'].includes(id));
    requireStep(Number.isSafeInteger(version) && version > 0 && validIds(order, clarified));
    if (id === 'revision' || id === 'review') requireStep(request);
    if (id === 'payment' || id === 'shipping') requireStep(order.processedCount > 0);
    return { id, version, clarified, request: request ? requestData(order, request) : null };
  } catch {
    return null;
  }
}

// После замены данных заявки старое согласование нельзя переносить на новый состав.
export function offerKey(order) {
  return JSON.stringify([order.number, order.invoice.number, order.items]);
}
