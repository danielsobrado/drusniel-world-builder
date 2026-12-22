import { clamp, hasPoint } from './worldMapRecords.js';
import { vectorSemanticVisibility } from './worldMapVector.js';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const CENTRED_TEXT = Object.freeze({ 'text-anchor': 'middle', 'dominant-baseline': 'central' });
const DEFAULT_BURG_COLOR = '#c58b3a';
/** Burg symbols and labels, in screen pixels at every zoom. */
const BURG_STYLE = Object.freeze({ suffix: '', radius: 2.7, ring: 0.9, text: 10.5, outline: 2.5, lift: 6 });
const CAPITAL_STYLE = Object.freeze({ suffix: ' capital', radius: 4.5, ring: 1.4, text: 12, outline: 3, lift: 8 });
const MARKER_TEXT_PX = 17;
const LABEL_TEXT_PX = Object.freeze({ minimum: 11, maximum: 34, province: 11.5, other: 16, outline: 3 });

function svg(name, attributes = {}) {
  const element = document.createElementNS(SVG_NAMESPACE, name);
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, String(value));
  }
  return element;
}

function group(name) {
  return svg('g', { class: `world-map-${name}` });
}

function textElement(text, attributes) {
  const element = svg('text', attributes);
  element.textContent = text;
  return element;
}

function safeClassName(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
}

function routeClass(name) {
  if (name.includes('sea')) return 'world-map-route-sea';
  if (name.includes('trail')) return 'world-map-route-trail';
  return 'world-map-route-road';
}

function setVisible(element, visible) {
  element.style.display = visible ? '' : 'none';
}

/**
 * The SVG drawing of a vector model: terrain fills, lines, symbols and labels,
 * bottom to top. Everything is in map units, so symbols and text are resized on
 * every zoom to keep their size on screen.
 */
export class WorldMapVectorScene {
  constructor(root, model, campaign) {
    this.model = model;
    /** Symbols and text of a fixed screen size: `{ element, ...pixels }`. */
    this.circles = [];
    this.texts = [];
    this.labels = [];

    this.fills = group('vector-fills');
    this.primaryBorders = svg('path', { class: 'world-map-border-primary' });
    this.secondaryBorders = svg('path', { class: 'world-map-border-secondary' });
    this.borders = group('borders');
    this.borders.append(this.secondaryBorders, this.primaryBorders);
    this.routes = this.drawRoutes(model.routes);
    this.rivers = this.drawRivers(model.rivers);
    this.entityLabels = group('entity-labels');
    this.player = this.drawPlayer();
    this.burgCapitals = group('burg-capitals');
    this.burgMinor = group('burg-minor');
    this.burgLabels = group('burg-labels');
    this.drawBurgs(campaign);
    this.markers = this.drawMarkers(campaign.markers);

    root.setAttribute('preserveAspectRatio', 'none');
    root.replaceChildren(
      svg('rect', {
        class: 'world-map-vector-ocean', x: 0, y: 0, width: model.width, height: model.height,
      }),
      this.fills,
      svg('path', { class: 'world-map-coastline', d: model.borders.coastline }),
      this.borders,
      this.routes,
      this.rivers,
      this.entityLabels,
      this.burgCapitals,
      this.burgMinor,
      this.burgLabels,
      this.markers,
      this.player,
    );
  }

  /** One path for each kind of route. */
  drawRoutes(routes) {
    const paths = new Map();
    for (const route of routes) {
      const name = safeClassName(route.group);
      paths.set(name, `${paths.get(name) ?? ''}${route.d}`);
    }
    const element = group('routes');
    for (const [name, d] of paths) {
      element.append(svg('path', { class: `world-map-route ${routeClass(name)}`, d }));
    }
    return element;
  }

  drawRivers(rivers) {
    const element = group('rivers');
    for (const { d, width } of rivers) {
      element.append(svg('path', { class: 'world-map-river', d, 'stroke-width': width }));
    }
    return element;
  }

  drawPlayer() {
    const halo = svg('circle', { class: 'world-map-player-halo' });
    const dot = svg('circle', { class: 'world-map-player-dot' });
    this.playerCircles = [halo, dot];
    this.circles.push({ element: halo, radius: 9 }, { element: dot, radius: 5, ring: 1.5 });
    const element = group('player');
    element.append(halo, dot);
    return element;
  }

  drawBurgs({ burgs, states }) {
    const stateById = new Map((states ?? []).map((state) => [Number(state.i), state]));
    for (const burg of burgs ?? []) {
      if (!hasPoint(burg) || burg.removed) continue;
      const style = burg.capital ? CAPITAL_STYLE : BURG_STYLE;
      const symbol = svg('circle', {
        class: `world-map-burg-symbol${style.suffix}`,
        cx: burg.x,
        cy: burg.y,
        fill: stateById.get(Number(burg.state))?.color ?? DEFAULT_BURG_COLOR,
      });
      (burg.capital ? this.burgCapitals : this.burgMinor).append(symbol);
      this.circles.push({ element: symbol, radius: style.radius, ring: style.ring });

      const label = textElement(burg.name ?? '', {
        class: `world-map-burg-label${style.suffix}`, x: burg.x, y: burg.y, 'text-anchor': 'middle',
      });
      this.burgLabels.append(label);
      this.texts.push({
        element: label, size: style.text, outline: style.outline, lift: style.lift, y: Number(burg.y),
      });
    }
  }

  drawMarkers(markers) {
    const element = group('markers');
    for (const marker of markers ?? []) {
      if (!hasPoint(marker)) continue;
      const icon = textElement(marker.icon || '•', {
        class: 'world-map-marker', x: marker.x, y: marker.y, ...CENTRED_TEXT,
      });
      element.append(icon);
      this.texts.push({ element: icon, size: MARKER_TEXT_PX, lift: 0, y: Number(marker.y) });
    }
    return element;
  }

  /** Colour the map by `preset`, with the borders and names that go with it. */
  showPreset(preset) {
    const { fillLayers, borders, labelSets } = this.model;
    this.fills.replaceChildren(...(fillLayers[preset] ?? []).map(({ d, color }) => (
      svg('path', { class: 'world-map-fill-region', d, fill: color })
    )));
    this.primaryBorders.setAttribute('d', borders.primaryByPreset[preset] ?? '');
    this.secondaryBorders.setAttribute('d', borders.secondaryByPreset[preset] ?? '');
    this.labels = (labelSets[preset] ?? []).map(({ name, kind, importance, x, y }) => ({
      element: textElement(name, {
        class: `world-map-entity-label ${safeClassName(kind)}`, x, y, ...CENTRED_TEXT,
      }),
      size: clamp(
        LABEL_TEXT_PX[kind === 'province' ? 'province' : 'other'] * importance,
        LABEL_TEXT_PX.minimum,
        LABEL_TEXT_PX.maximum,
      ),
    }));
    this.entityLabels.replaceChildren(...this.labels.map(({ element }) => element));
  }

  /** Show the chosen layers, leaving out what `zoom` is too far out to read. */
  showLayers(layers, zoom) {
    const readable = vectorSemanticVisibility(zoom);
    setVisible(this.borders, layers.borders);
    setVisible(this.routes, layers.routes);
    setVisible(this.rivers, layers.rivers);
    setVisible(this.burgCapitals, layers.burgs);
    setVisible(this.burgMinor, layers.burgs && readable.minorBurgs);
    setVisible(this.entityLabels, layers.labels);
    setVisible(this.burgLabels, layers.burgs && layers.labels && readable.burgLabels);
    setVisible(this.markers, layers.markers && readable.markers);
  }

  /** Keep symbols and text at their screen size, given how many map units a pixel spans. */
  scaleSymbols(unitsPerPixel) {
    for (const { element, radius, ring } of this.circles) {
      element.setAttribute('r', radius * unitsPerPixel);
      if (ring) element.setAttribute('stroke-width', ring * unitsPerPixel);
    }
    for (const { element, size, outline, lift, y } of this.texts) {
      element.setAttribute('font-size', size * unitsPerPixel);
      element.setAttribute('y', y - lift * unitsPerPixel);
      if (outline) element.style.strokeWidth = `${outline * unitsPerPixel}px`;
    }
    for (const { element, size } of this.labels) {
      element.setAttribute('font-size', size * unitsPerPixel);
      element.style.strokeWidth = `${LABEL_TEXT_PX.outline * unitsPerPixel}px`;
    }
  }

  /** Mark the player at a share of the map, or hide the mark without one. */
  placePlayer(position) {
    setVisible(this.player, Boolean(position));
    if (!position) return;
    for (const circle of this.playerCircles) {
      circle.setAttribute('cx', clamp(position.nx, 0, 1) * this.model.width);
      circle.setAttribute('cy', clamp(position.nz, 0, 1) * this.model.height);
    }
  }
}
