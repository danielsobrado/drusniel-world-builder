import { wearPlan } from './RoomWearPlan.js';
import { packShadowTree } from './RoomShadowTreeBake.js';
import { bakeVisibility } from './RoomVisibilityBake.js';
import { bakeTransport } from './RoomTransportBake.js';
import { usesOpeningBake } from './OpeningBake.js';
import { drainJob } from '../../SettlementArrayJobs.js';
import { bakeRoomProbes } from './RoomProbeBake.js';
import { addRoom, houseShell, roomLevels } from '../SettlementInteriorGeometry.js';
import { InteriorBuilder } from './InteriorBuilder.js';
import { worktopHeights } from './Worktops.js';
import { fittedLayout } from './InteriorConstruction.js';
import { frameRole } from './InteriorRoomIndex.js';
import { bakeShell } from './RoomShellBake.js';
import { lightChannels } from './InteriorLightRanges.js';

/** Trace once against the geometry that will be visible at the end of the dissolve. */
export function bakeRoomUpdate({ building, recipe, limits, lighting, lightOnly, refine }, props) {
  const shell = houseShell(building);
  const age = !lightOnly && refine && lighting?.bounce?.ageing;
  const chips = age && recipe ? { chipRate: age.chipRate * recipe.wear, chipSize: age.chipSize } : null;
  const finish = chips ? { ...recipe, frame: { ...recipe.frame,
    stone: { ...recipe.frame.stone, ...chips }, profile: { ...recipe.frame.profile, ...chips } } } : recipe;
  const layout = !lightOnly && shell && fittedLayout(building, shell, finish, limits, refine ? worktopHeights(recipe) : null);
  if (!shell || (!lightOnly && !layout)) return { groups: null };
  const bounce = refine && lighting ? { ...lighting.bounce, splitFire: true } : lighting?.bounce;
  // Shared meshes already own their geometry and direct emitter phases.
  const lightUpdate = key => (lightOnly || !frameRole(key)) && (usesOpeningBake(key) || key === 'flame');
  const builder = new InteriorBuilder({ bounce, lightUpdate: refine ? lightUpdate : null });
  builder.sourceMotion = Boolean(refine);
  builder.sealFloor = Boolean(refine);
  if (lightOnly) builder.worktops = recipe?.worktops;
  builder.fitShelves = Boolean(refine);
  builder.detailContacts = refine && layout ? bounce?.contact : null;
  const plan = addRoom(builder, building, shell, props, layout || null, lighting?.moods[0]);
  const groups = lightOnly ? [] : drainJob(builder.batches.arraysJob(frameRole));
  const channels = refine ? lightChannels(drainJob(builder.batches.arraysJob(key => lightOnly || !frameRole(key)))) : [];
  if (groups.length && builder.bounce && (builder.bounce.landmark || bounce.transportGrid)) {
    const levels = roomLevels(building);
    if (bounce.transportGrid) {
      const visibility = bakeVisibility(plan, builder, levels.floor);
      if (visibility) {
        groups[0].visibility = visibility;
        if (age) groups[0].ageing = wearPlan(plan, recipe, shell, builder.contacts, levels.floor, age);
        if (bounce.meshShadows) {
          const tree = packShadowTree(builder.bounce.tracer, builder.firstFurnitureTriangle, levels.floor);
          if (tree) groups[0].shadowTree = tree;
        }
        if (builder.shellMap) {
          groups[0].shellMap = bakeShell(builder, shell, levels, bounce.shellMap);
          // The wide pool before the fire, not the flames behind the jambs, models what stands in the room.
          const [x, y, z] = builder.lights.filter(light => light.hearth).at(-1)?.at ?? [];
          if (z !== undefined) groups[0].hearthAt = [x, y - levels.floor, z];
        }
        groups[0].transport = bakeTransport(builder.bounce, shell, levels, bounce.transportGrid);
      }
    }
    if (builder.bounce.landmark && !builder.partition) groups[0].probes = bakeRoomProbes(builder.bounce, shell, levels);
    groups[0].probeFloor = levels.floor;
    groups[0].probeHeight = levels.height;
  }
  return { groups, channels };
}

export function bakeFrame(message, props) {
  return bakeRoomUpdate(message, props).groups;
}
