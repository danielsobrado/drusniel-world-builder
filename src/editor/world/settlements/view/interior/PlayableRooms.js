import { interiorLighting } from '../../../../../config/InteriorLighting.js';
import { InteriorResidency } from './InteriorResidency.js';
import { RoomTransport } from './RoomTransport.js';
import { RoomLightAtlas } from './RoomLightAtlas.js';
import { roomMood, validateMoods } from './RoomMood.js';
import { validateBounce } from './RoomBounce.js';
import { validateResponse } from './RoomReflection.js';
import { sunlightReturn, townGlow } from './PatchGlow.js';

export function playableRooms(view) {
  const profile = interiorLighting();
  if (!profile || !view.renderer) return null;
  validateBounce(profile.bounce);
  validateMoods(profile.moods);
  validateResponse(profile.response);
  const owner = new InteriorResidency(profile.detail);
  owner.profile = profile;
  const transfer = { ...profile.bounce, highlights: Boolean(profile.highlightGain && profile.gpu) };
  if (profile.gpu && profile.mode !== 'base' && view.renderer.isWebGPURenderer && !view.renderer.backend?.isWebGLBackend) owner.atlas = new RoomLightAtlas(profile.atlasSide, profile.landmarks.probeGrid, profile.atlasRowsPerLayer);
  if (owner.atlas && profile.transport) {
    transfer.transportGrid = profile.transport.grid;
    transfer.meshShadows = profile.transport.meshShadows;
    owner.atlas.transport = new RoomTransport(profile.transport, owner.atlas.emitters, profile.torch);
  }
  owner.decorate = site => {
    const region = site.plan.profile;
    const realm = region?.hasRegionalIdentity ? region.identity?.loreRealm : null;
    site.interiorResponse = { ...profile.response, atlas: owner.atlas, highlightGain: profile.highlightGain };
    site.interiorGlow = townGlow(profile.patchGlow, realm) ?? sunlightReturn(profile.sunReturn);
    site.lightingFor = building => {
      const landmark = profile.mode === 'landmark' || profile.landmarks.kinds.includes(building.kind);
      const bounce = landmark && owner.atlas ? { ...transfer, landmark: profile.landmarks } : owner.atlas ? transfer : profile.bounce;
      return { bounce, moods: [roomMood(profile.moods, realm, building.kind)] };
    };
  };
  return owner;
}
