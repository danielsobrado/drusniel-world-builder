const PAGES = {
  world: 'Presets',
  map: 'Map source',
  assets: 'Assets',
  grass: 'Grass',
  lighting: 'Lighting',
  weather: 'Weather',
};

export class WorkspaceSettings {
  constructor(panel) {
    this.panel = panel;
    this.page = 'grass';
    const tabs = document.createElement('div');
    tabs.className = 'workspace-settings-tabs';
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', 'Global settings');
    this.tabs = tabs;
    this.sections = Object.fromEntries(Object.entries(PAGES).map(([key, label]) => {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.textContent = label;
      tab.dataset.settingsPage = key;
      tabs.append(tab);
      const section = document.createElement('div');
      section.className = 'workspace-settings-page';
      return [key, section];
    }));
    let page = 'grass';
    for (const [index, element] of [...panel.children].entries()) {
      if (index === 0) this.sections.world.append(element);
      else if (index === 1) this.sections.map.append(element);
      else if (index === 2 || element.classList.contains('biome-asset-settings')) this.sections.assets.append(element);
      else {
        if (element.classList.contains('panel-head') && element.querySelector('h2')?.textContent === 'Post-processing') page = 'lighting';
        this.sections[page].append(element);
      }
    }
    panel.append(tabs, ...Object.values(this.sections));
    tabs.addEventListener('click', ({ target }) => {
      if (target.dataset.settingsPage) this.show(target.dataset.settingsPage);
    });
    this.show(this.page);
  }

  setWeather(element) {
    const button = this.tabs.querySelector('[data-settings-page="weather"]');
    button.hidden = !element;
  }

  show(page) {
    this.page = page;
    for (const [key, section] of Object.entries(this.sections)) {
      section.hidden = this.docked && key !== page;
    }
    for (const button of this.tabs.children) button.setAttribute('aria-pressed', String(button.dataset.settingsPage === page));
  }

  setDocked(docked) {
    this.docked = docked;
    this.show(this.page);
  }
}
