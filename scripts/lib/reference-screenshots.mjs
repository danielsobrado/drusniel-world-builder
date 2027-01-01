/** What the reference screenshots are called and what the file beside each picture says. */

/** Patch versions share a folder: 0.11.3 is 0.11. */
export const versionFolder = (version) => version.split('.').slice(0, 2).join('.');

export function sceneKind(scene) {
  const kind = ['site', 'room', 'world'].find((key) => scene[key] !== undefined);
  if (!kind) throw new Error(`Scene "${scene.id}" names no site, room or world`);
  return kind;
}

const place = ({ kind, site, pose, burg, room, world, at, along }) => ({
  site: () => `Location \`${site}\`, pose \`${pose}\``,
  room: () => `Town ${burg}, building ${room}, seen from \`${pose}\``,
  world: () => `World \`${world}\`, ${at ? `x ${at[0]}, z ${at[1]}` : `main street of town ${burg}, ${along} of the way out`}`,
})[kind]();

const time = (hour) => `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.round(hour % 1 * 60)).padStart(2, '0')}`;

/** @returns {string} how to take a picture again, by the tool or by hand */
export function guideOf({ scene, camera, version, commit, size, adapter, query }) {
  return `# ${scene.id}

![${scene.shows}](${scene.id}.jpg)

${scene.shows}.

| | |
|---|---|
| Place | ${place(scene)} |
| Time and weather | ${time(scene.hour)}, ${scene.weather === 'off' ? 'clear' : scene.weather} |
| Version | ${version}, commit ${commit} |
| Picture | ${size.join(' × ')}, WebGPU on ${adapter}, settings as shipped |

Take it again with \`npm run dev\` running:

\`\`\`sh
npm run screenshots -- --only ${scene.id}
\`\`\`

Or by hand: open \`/${query}\` and run this in the browser's console.

\`\`\`js
${camera}
\`\`\`
`;
}
