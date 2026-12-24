import { stages } from './order.js';
import { initialReview, transition } from './workflow.js';

// Флаг задаётся в исходниках. У покупателя нет переключателя режима.
export const DEMO_MODE = true;

// После согласования даже через меню нельзя изменить решение или пропустить оплату.
export function allowedDemoAction(action, id, savedId) {
  if (!DEMO_MODE) return false;
  // Полный перезапуск демо доступен даже после согласования.
  if (action === 'reset') return true;
  if (action === 'paid') return id === 'payment' && savedId !== 'shipping';
  if (['payment', 'shipping'].includes(savedId)) return action === savedId;
  if (action === 'reply') return id === 'revision';
  return stages.some(stage => stage.id === action);
}

export function demoOptions(id, savedId) {
  const options = [...stages];
  if (id === 'revision') options.push({ id: 'reply', title: 'Ответ менеджера' });
  if (id === 'payment') options.push({ id: 'paid', title: 'Оплата поступила' });
  options.push({ id: 'reset', title: 'Начать демо заново' });
  return options.map(option => ({ ...option, disabled: !allowedDemoAction(option.id, id, savedId) }));
}

// Для прямого перехода к доработке нужен пример запроса, даже если его ещё не отправляли.
export function demoState(order, id, saved) {
  if (saved?.id === id) return saved;
  if (id === 'revision') {
    return transition(order, initialReview, {
      type: 'request', version: initialReview.version,
      comment: 'Уточните ближайшие сроки отгрузки доступных товаров.', ids: [],
    });
  }
  if (id === 'payment') return { ...initialReview, id };
  return null;
}
