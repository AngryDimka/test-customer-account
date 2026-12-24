import { money, shippingText } from './order.js';
import { initialReview, transition, restoreFlow, offerKey } from './workflow.js';

function reviewList(container, items, describe) {
  container.replaceChildren(...items.map(item => {
    const row = document.createElement('li');
    row.textContent = describe(item);
    return row;
  }));
}

const requestedName = item => `№ ${item.id} · ${item.clientName} — ${item.quantity} ${item.unit}`;

export function setupReview(order, onChange) {
  const find = selector => document.querySelector(selector);
  const key = 'buyer-cabinet:v1:' + order.number;
  const confirmation = find('#confirmation');
  const changes = find('#changes');
  const verified = find('#verified');
  const comment = find('#comment');
  const confirmButton = find('#confirm-approve');
  const sendButton = find('#send-request');
  let view;
  let storageAvailable = true;
  let snapshot;

  function read() {
    try {
      return localStorage.getItem(key);
    } catch {
      storageAvailable = false;
      find('#storage-note').hidden = false;
      return null;
    }
  }

  let raw = read();
  let state = restoreFlow(order, raw);

  function closeDialogs() {
    confirmation.close();
    changes.close();
    snapshot = null;
  }

  function sync() {
    if (!storageAvailable) return false;
    const latest = read();
    if (!storageAvailable || latest === raw) return false;
    closeDialogs();
    raw = latest;
    state = restoreFlow(order, raw);
    onChange(state);
    return true;
  }

  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) sync();
  });

  function apply(event) {
    if (sync()) return;
    const next = event.type === 'reset' ? null : transition(order, state ?? initialReview, event);
    closeDialogs();
    state = next;
    raw = next ? JSON.stringify({ ...next, offer: offerKey(order) }) : null;
    try {
      if (raw) localStorage.setItem(key, raw);
      else localStorage.removeItem(key);
    } catch {
      storageAvailable = false;
      find('#storage-note').hidden = false;
    }
    onChange(state);
  }

  function render(current) {
    view = current;
    const reviewing = view.stage.id === 'review';
    find('.review-actions').hidden = !reviewing;
    find('#approve').disabled = !view.invoice;
    find('#download').classList.toggle('muted-link', reviewing);
    const request = state?.request;
    find('#feedback').hidden = !request || !['review', 'revision'].includes(view.stage.id);
    if (find('#feedback').hidden) return;
    find('#request-text').textContent = request.comment;
    const items = view.items.filter(item => request.ids.includes(item.id));
    reviewList(find('#request-items'), items, requestedName);
    const replied = state.id === 'review';
    find('#feedback-title').textContent = replied
      ? `Предложение обновлено · Версия\u00a0${state.version}` : 'Ваш запрос на изменения';
    find('#reply-label').hidden = find('#request-label').hidden = !replied;
    const available = !items.length || items.some(item => item.status === 'matched');
    const reply = available
      ? 'Подтвердили ближайшие сроки отгрузки для доступных товаров из запроса. Сроки отмечены в списке. Состав и цены прежние.'
      : 'Поставщики подтвердили отсутствие выбранных товаров. Замен пока нет. Состав и цены предложения прежние.';
    find('#manager-reply').textContent = replied ? reply
      : 'Для имитации ответа выберите «Демо» → «Ответ менеджера».';
  }

  for (const button of document.querySelectorAll('[data-dismiss]')) {
    button.onclick = () => button.closest('dialog').close();
  }

  function startDecision() {
    if (sync() || view.stage.id !== 'review' || confirmation.open || changes.open) return false;
    snapshot = { version: state?.version ?? 1, total: view.counts.total };
    return true;
  }

  find('#approve').onclick = () => {
    if (!view.invoice || !startDecision()) return;
    verified.checked = false;
    confirmButton.disabled = true;
    find('.offer-summary').open = false;
    find('#offer-ref').textContent = `Заявка № ${order.number} · Версия ${snapshot.version}`;
    find('#offer-count').textContent = `Состав счёта (${view.counts.matched})`;
    find('#offer-total').textContent = money(snapshot.total);
    const included = view.items.filter(item => item.status === 'matched');
    reviewList(find('#offer-rows'), included, item => {
      const eta = shippingText(item.shippingEta).join(' ').trim();
      return `№ ${item.id} · ${item.supplierName}\n${item.quantity} ${item.unit} × ${money(item.unitPriceKopecks)} = ${money(item.lineTotalKopecks)} · ${eta}`;
    });
    const excluded = view.items.filter(item => item.status !== 'matched');
    find('.exclusions').hidden = !excluded.length;
    reviewList(find('#omitted-rows'), excluded, requestedName);
    confirmation.showModal();
    confirmation.scrollTop = 0;
  };
  verified.onchange = () => { confirmButton.disabled = !verified.checked; };
  find('#approve-form').onsubmit = event => {
    event.preventDefault();
    if (!confirmation.open || !verified.checked || confirmButton.disabled || !snapshot) return;
    confirmButton.disabled = true;
    apply({ type: 'approve', ...snapshot, confirmed: verified.checked });
  };

  function updateComment() {
    const invalid = !comment.value.trim() || comment.value.length > comment.maxLength;
    sendButton.disabled = invalid;
    find('#char-count').textContent = `${comment.value.length} / ${comment.maxLength}`;
    find('#comment-error').textContent = invalid && comment.value ? 'Введите текст запроса' : '';
  }
  comment.oninput = updateComment;
  const selectedIds = () => [...find('#choice-rows').querySelectorAll('input:checked')].map(field => Number(field.value));
  function updateSelected() {
    const count = selectedIds().length;
    find('#chosen').textContent = count ? `Выбрано ${count}` : 'Необязательно';
  }
  find('#choice-rows').onchange = updateSelected;
  find('#request-change').onclick = () => {
    if (!startDecision()) return;
    comment.value = '';
    find('.choices').open = false;
    find('#choice-rows').replaceChildren(...view.items.map(item => {
      const label = document.createElement('label');
      label.className = 'tick';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.value = item.id;
      label.append(box, requestedName(item));
      return label;
    }));
    updateSelected();
    updateComment();
    changes.showModal();
    changes.scrollTop = 0;
  };
  find('#changes-form').onsubmit = event => {
    event.preventDefault();
    updateComment();
    if (!changes.open || sendButton.disabled || !snapshot) return;
    sendButton.disabled = true;
    apply({ type: 'request', ...snapshot, ids: selectedIds(), comment: comment.value });
  };

  return { render, apply, get state() { return state; } };
}
