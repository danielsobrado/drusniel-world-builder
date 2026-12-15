import { cupMaterial } from './TavernCup.js';
import { thresholdMaterial } from './TavernThreshold.js';
import { Mesh, MeshStandardNodeMaterial } from 'three/webgpu';
import { disposeModelParts } from '../../../assets/modelParts.js';
import { createProceduralWorkshopComponentParts } from '../../../workshop/ProceduralWorkshopComponentParts.js';
import { withWorkshopSurfaceOverrides } from '../../../workshop/ProceduralWorkshopSurfaceOverrides.js';
import { buildingRecipe, generatedHouseArchitecture } from '../../../world/settlements/SettlementBuildingCatalog.js';
import { HOUSE_SHELL } from '../../../world/settlements/view/SettlementInteriorGeometry.js';
import { createInteriorMeshes } from '../../../world/settlements/view/interior/InteriorMeshes.js';
import { cutEntrance } from './DoorwayCut.js';
import { matchTavern } from './TavernLayout.js';
import { tavernBatches } from './TavernGeometry.js';

function tavernShell(room, style, surfaces) {
  const { building, shell, height } = room;
  const { kind, variant, grammar, pad, yaw, door, x, z } = building;
  const architecture = generatedHouseArchitecture(kind, variant, grammar);
  const recipe = buildingRecipe(style, kind, variant, { architecture });
  const parts = withWorkshopSurfaceOverrides(surfaces, () => createProceduralWorkshopComponentParts(recipe));
  const floor = HOUSE_SHELL.floorOffset;
  const margin = room.settings.revealClearance;
  const opening = { ...shell, doorLeft: shell.doorLeft - margin, doorRight: shell.doorRight + margin };
  const top = Math.min(floor + height - 0.25, door.height);
  try {
    return parts.map(({ geometry, material, matrix }) => {
      if (matrix) geometry.applyMatrix4(matrix);
      cutEntrance(geometry, opening, floor - margin, top + margin);
      const mesh = new Mesh(geometry, material);
      mesh.name = 'marlne-tavern-' + material.userData.workshopSlot;
      mesh.position.set(x, pad, -z);
      mesh.rotation.y = Math.PI - yaw;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.skipWarmup = true;
      mesh.userData.reviewShell = true;
      return mesh;
    });
  } catch (error) {
    disposeModelParts(parts);
    throw error;
  }
}

function interior(room, props, surfaces, study) {
  const { metal, wet } = room.settings;
  const batches = tavernBatches(room, props, study);
  const materials = new Map([
    ['polished', study ? cupMaterial(room, study.cup)
      : new MeshStandardNodeMaterial({ color: '#b79366', roughness: metal.roughness, metalness: metal.metalness })],
    ['wet', study ? thresholdMaterial(room, surfaces.stone, study.film)
      : new MeshStandardNodeMaterial({ color: '#493c30', roughness: wet.roughness, metalness: 0 })],
  ]);
  for (const [key, material] of materials) material.name = 'tavern-' + key;
  const meshes = createInteriorMeshes(batches, { ...surfaces, props: props?.surface }, materials);
  for (const mesh of meshes) {
    if (mesh.userData.interiorKey === 'wet' || mesh.userData.interiorKey === 'polished') mesh.receiveShadow = true;
  }
  return meshes;
}

export function createTavernReview(control, settings, state, study = null) {
  const match = matchTavern(control, settings, state);
  return (entry, plan) => {
    const candidate = match(entry, plan);
    if (!candidate) return null;
    const { room, index, solids } = candidate;
    let shell = [];
    return {
      index, solids, study,
      meshes(props, surfaces) {
        if (study && (!surfaces?.stone?.color || !surfaces.stone.arm || !surfaces.stone.normal)) {
          throw new Error('Wet threshold requires the complete stone surface');
        }
        shell = tavernShell(room, plan.profile.style, surfaces);
        return [...shell, ...interior(room, props, surfaces, study)];
      },
      dispose() {
        disposeModelParts(shell);
        shell = [];
      },
    };
  };
}
