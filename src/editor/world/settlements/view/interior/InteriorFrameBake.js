import { drainJob } from '../../SettlementArrayJobs.js';
import { addHouse, houseShell } from '../SettlementInteriorGeometry.js';
import { InteriorBuilder } from './InteriorBuilder.js';
import { fittedLayout } from './InteriorConstruction.js';
import { frameRole } from './InteriorRoomIndex.js';

/** The worker receives plain data. Only the changing roles leave it. */
export function bakeFrame({ building, recipe, limits, lighting = null }, props) {
  const shell = houseShell(building);
  const layout = shell && fittedLayout(building, shell, recipe, limits);
  if (!layout) return null;
  const builder = new InteriorBuilder({ bounce: lighting?.bounce });
  addHouse(builder, building, shell, props, layout, lighting?.moods[0]);
  return drainJob(builder.batches.arraysJob(frameRole));
}
