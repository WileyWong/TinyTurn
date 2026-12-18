let container = null;

function getContainer() {
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container';
    container.setAttribute('aria-live', 'polite');
    container.setAttribute('aria-atomic', 'false');
    document.body.appendChild(container);
  }
  return container;
}

export function showToast(message, type = 'info', duration = 3600) {
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.textContent = message;
  const host = getContainer();
  host.appendChild(el);
  const remove = () => {
    el.remove();
    if (!host.childElementCount) {
      host.remove();
      container = null;
    }
  };
  setTimeout(remove, duration);
  el.addEventListener('click', remove);
}
