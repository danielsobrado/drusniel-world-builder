/** Transfer exact samples as arrays instead of cloning thousands of small objects. */
export function packSampleTable(samples) {
  const entries = [...samples];
  const coordinates = new Float64Array(entries.length * 2);
  const names = new Set();
  entries.forEach(([key, record], index) => {
    coordinates.set(key.split(':').map(Number), index * 2);
    for (const name of Object.keys(record)) names.add(name);
  });
  const columns = [...names].map(name => {
    const numeric = entries.every(([, record]) => !(name in record) || typeof record[name] === 'number');
    const values = numeric ? new Float64Array(entries.length) : new Uint32Array(entries.length);
    const present = new Uint8Array(entries.length);
    const dictionary = [], indices = new Map();
    entries.forEach(([, record], index) => {
      if (!(name in record)) return;
      present[index] = 1;
      const value = record[name];
      if (numeric) values[index] = value;
      else {
        if (!indices.has(value)) { indices.set(value, dictionary.length); dictionary.push(value); }
        values[index] = indices.get(value);
      }
    });
    return { name, numeric, values, present, dictionary };
  });
  return { coordinates, columns, size: entries.length };
}

export function sampleTableBuffers(table) {
  if (!table) return [];
  return [table.coordinates.buffer, ...table.columns.flatMap(column => [column.values.buffer, column.present.buffer])];
}

function sameCoordinate(a, b) { return a === b || (Number.isNaN(a) && Number.isNaN(b)); }

export function createSampleLookup(table) {
  if (!table || table instanceof Map) return table;
  const { coordinates, columns, size } = table;
  const indices = new Map(), records = new Map();
  for (let index = 0; index < size; index++) {
    const x = coordinates[index * 2], z = coordinates[index * 2 + 1];
    const previous = indices.get(x);
    if (previous === undefined) indices.set(x, index);
    else if (typeof previous === 'number') {
      const previousZ = coordinates[previous * 2 + 1];
      if (sameCoordinate(previousZ, z)) indices.set(x, index);
      else indices.set(x, new Map([[previousZ, previous], [z, index]]));
    } else previous.set(z, index);
  }

  function getAt(x, z) {
    const row = indices.get(x);
    const index = typeof row === 'number'
      ? (sameCoordinate(coordinates[row * 2 + 1], z) ? row : undefined)
      : row?.get(z);
    if (index === undefined) return undefined;
    let record = records.get(index);
    if (!record) {
      record = {};
      for (const column of columns) if (column.present[index]) {
        record[column.name] = column.numeric ? column.values[index] : column.dictionary[column.values[index]];
      }
      Object.freeze(record);
      records.set(index, record);
    }
    return record;
  }

  return {
    getAt,
    get(key) {
      if (typeof key !== 'string') return undefined;
      const separator = key.indexOf(':');
      if (separator < 0) return undefined;
      const x = Number(key.slice(0, separator)), z = Number(key.slice(separator + 1));
      return key === `${x}:${z}` ? getAt(x, z) : undefined;
    },
  };
}

export function getPreparedSample(lookup, x, z) {
  return (lookup?.getAt ? lookup.getAt(x, z) : lookup?.get(`${x}:${z}`)) ?? null;
}
