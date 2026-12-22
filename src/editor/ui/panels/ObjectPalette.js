import { escapeHtml } from '../markup.js';
import { elementByRole, markActive, onButton } from './panelElements.js';

const ALL_CATEGORIES = 'all';
const CATEGORY_LABELS = Object.freeze({
  all: 'All',
  building: 'Buildings',
  defense: 'Defense',
  civic: 'Civic',
  nature: 'Nature',
  workshop: 'Workshop',
});

function categoryLabel(category) {
  return CATEGORY_LABELS[category] ?? category.replace(/^\w/, (first) => first.toUpperCase());
}

function objectCard({ key, label, color, icon, footprint }) {
  return `
            <button
              class="object-card"
              type="button"
              data-object-key="${escapeHtml(key)}"
              title="${escapeHtml(label)}"
            >
              <span class="object-card__icon" style="--object-color:${escapeHtml(color)}">
                ${escapeHtml(icon)}
              </span>
              <span class="object-card__label">${escapeHtml(label)}</span>
              <span class="object-card__size">${footprint.width}×${footprint.depth}</span>
            </button>
          `;
}

function objectGroup(category, definitions) {
  return `
      <div class="object-group">
        <h3 class="object-group__title">${escapeHtml(categoryLabel(category))}</h3>
        <div class="object-grid">
          ${definitions.map(objectCard).join('')}
        </div>
      </div>
    `;
}

/** The searchable, categorised list of placeable objects. */
export class ObjectPalette {
  constructor({ root, catalog }) {
    this.baseCatalog = [...catalog];
    this.catalog = [];
    this.byKey = new Map();
    this.query = '';
    this.category = ALL_CATEGORIES;
    this.selectedKey = null;
    this.list = elementByRole(root, 'object-palette');
    this.search = elementByRole(root, 'object-search');
    this.chips = elementByRole(root, 'object-categories');
    this.total = elementByRole(root, 'object-total');
    this.setExtraDefinitions([]);
  }

  bind(commands) {
    onButton(this.list, 'objectKey', (key) => commands.execute('object.definition', key));
    onButton(this.chips, 'objectCategory', (category) => commands.execute('object.category', { category }));
    this.search.addEventListener('input', () => {
      this.query = this.search.value;
      this.renderList();
    });
  }

  /** Offer these beside the shipped objects, replacing the last such set. */
  setExtraDefinitions(definitions) {
    this.catalog = [...this.baseCatalog, ...definitions];
    this.byKey = new Map(this.catalog.map((definition) => [definition.key, definition]));
    this.renderChips();
    this.renderList();
  }

  showCategory(category, { clearSearch = false } = {}) {
    this.category = category;
    if (clearSearch) {
      this.query = '';
      this.search.value = '';
    }
    markActive(this.chips, 'objectCategory', category);
    this.renderList();
  }

  select(key) {
    this.selectedKey = key;
    markActive(this.list, 'objectKey', key);
  }

  matches() {
    const query = this.query.trim().toLowerCase();
    return this.catalog.filter(({ key, label, category }) => (
      (this.category === ALL_CATEGORIES || category === this.category)
      && [label, key, category].some((text) => text.toLowerCase().includes(query))
    ));
  }

  renderChips() {
    const counts = new Map([[ALL_CATEGORIES, this.catalog.length]]);
    for (const { category } of this.catalog) {
      counts.set(category, (counts.get(category) ?? 0) + 1);
    }
    if (!counts.has(this.category)) this.category = ALL_CATEGORIES;
    this.chips.innerHTML = Array.from(counts, ([category, count]) => `
        <button class="chip" type="button" data-object-category="${escapeHtml(category)}">
          ${escapeHtml(categoryLabel(category))}<span class="chip__count">${count}</span>
        </button>
      `).join('');
    markActive(this.chips, 'objectCategory', this.category);
  }

  renderList() {
    const matches = this.matches();
    this.total.textContent = matches.length === this.catalog.length
      ? `${this.catalog.length}`
      : `${matches.length} / ${this.catalog.length}`;
    if (matches.length === 0) {
      this.list.innerHTML = '<p class="palette-empty">No objects match this filter.</p>';
      return;
    }
    this.list.innerHTML = [...Map.groupBy(matches, ({ category }) => category)]
      .map(([category, definitions]) => objectGroup(category, definitions))
      .join('');
    markActive(this.list, 'objectKey', this.selectedKey);
  }
}
