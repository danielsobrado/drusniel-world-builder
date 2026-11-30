/** Wires the `data-tab` buttons of the tablist in `host` to their panels; returns the function that shows a tab. */
export function bindWorkspaceTabs(host) {
  const list = host.querySelector('[role="tablist"]');
  const tabs = [...list.querySelectorAll('[role="tab"]')];
  const show = (id) => {
    for (const tab of tabs) {
      const selected = tab.dataset.tab === id;
      tab.setAttribute('aria-selected', selected);
      tab.tabIndex = selected ? 0 : -1;
      host.querySelector(`#${tab.getAttribute('aria-controls')}`).hidden = !selected;
    }
  };
  list.addEventListener('click', ({ target }) => {
    const tab = target.closest('[role="tab"]');
    if (tab) show(tab.dataset.tab);
  });
  list.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const index = tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true');
    const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
    show(next.dataset.tab);
    next.focus();
  });
  return show;
}
