let nextGroup = 0;

// Keep the panels mounted so a section switch preserves the operator's fields and files.
export function adminSections(parent, label, sections, {selected, onSelect} = {}) {
  const prefix = `admin-section-${++nextGroup}`;
  const tabs = new Map();
  const panels = new Map();
  const list = document.createElement('div');
  list.className = 'project-subnav admin-section-nav';
  list.setAttribute('role', 'tablist');
  list.setAttribute('aria-label', label);
  list.hidden = sections.length < 2;
  parent.append(list);

  let current;
  function select(key) {
    if (!panels.has(key) || current === key) return;
    const previous = current;
    current = key;
    for (const [id, panel] of panels) {
      const active = id === key;
      panel.hidden = !active;
      const tab = tabs.get(id);
      tab.tabIndex = active ? 0 : -1;
      tab.setAttribute('aria-selected', String(active));
    }
    if (previous !== undefined) onSelect?.(key);
  }

  for (const [key, title] of sections) {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.id = `${prefix}-${key}-tab`;
    tab.textContent = title;
    tab.setAttribute('role', 'tab');
    const panel = document.createElement('section');
    panel.className = 'admin-section-panel';
    panel.id = `${prefix}-${key}`;
    panel.setAttribute('role', sections.length > 1 ? 'tabpanel' : 'region');
    if (sections.length > 1) panel.setAttribute('aria-labelledby', tab.id);
    else panel.setAttribute('aria-label', title);
    tab.setAttribute('aria-controls', panel.id);
    tab.addEventListener('click', () => select(key));
    panel.addEventListener('admin-reveal', () => select(key));
    tabs.set(key, tab);
    panels.set(key, panel);
    list.append(tab);
    parent.append(panel);
  }

  list.addEventListener('keydown', event => {
    const buttons = [...tabs.values()];
    const index = buttons.indexOf(event.target);
    if (index < 0) return;
    let next;
    switch (event.key) {
      case 'ArrowRight': next = (index + 1) % buttons.length; break;
      case 'ArrowLeft': next = (index + buttons.length - 1) % buttons.length; break;
      case 'Home': next = 0; break;
      case 'End': next = buttons.length - 1; break;
      default: return;
    }
    event.preventDefault();
    buttons[next].focus();
    select(sections[next][0]);
  });
  select(panels.has(selected) ? selected : sections[0]?.[0]);
  return {panels, select, get selected() { return current; }};
}
