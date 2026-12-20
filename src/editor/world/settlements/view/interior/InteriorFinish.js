import { craft } from '../../../../craft/settings.generated.js';
import { finishFor } from '../../../../craft/finish.js';
import { hashInts } from '../../SettlementProfile.js';
import { seeded } from './RoomPlan.js';

const clamp = x => Math.max(0, Math.min(1, x));
const lerp = ([low, high], t) => low + (high - low) * t;
const tint = (color, multiplier, gain) => color.map((v, i) => clamp(v * multiplier[i] * gain));
const finite = (value, fallback) => Number.isFinite(value) ? value : fallback;
const textHash = key => Array.from(String(key)).reduce((h, c) => hashInts(h, c.codePointAt(0)), 0);

export function interiorContext({ generator, settlement, plan, tileSize }) {
  const { identity, rank } = plan.profile ?? {};
  const regional = plan.profile?.hasRegionalIdentity;
  const ancestry = settlement.primaryAncestry ?? (regional ? identity?.primaryAncestry : null);
  const geography = identity?.geography;
  const culture = settlement.cultureKey ?? settlement.culture ?? (regional ? identity?.cultureKey : null);
  return {
    seed: hashInts(generator?.seed, settlement.id, textHash(culture), textHash(ancestry)),
    cultureSeed: textHash(culture ?? plan.profile?.style?.key),
    rank, ancestry, port: settlement.port || geography?.hasWaterAccess, wetland: geography?.isWetland,
    sample(building) {
      if (!(tileSize > 0) || !generator?.sampleEnvironmentClimate) return null;
      const x = settlement.cellX + building.x / tileSize, z = settlement.cellZ + building.z / tileSize;
      if (!Number.isFinite(x + z)) return null;
      const climate = generator.sampleEnvironmentClimate(x, z);
      return climate?.valid ? climate : null;
    },
  };
}

/** Clone only the worker payload. Both tiers must receive identical loose furniture. */
export function craftBuilding(site, building) {
  const context = site.roomIndex?.context;
  const climate = context?.sample?.(building);
  const r = craft.regional;
  const wet = context?.wetland ? r.wetland : context?.port ? r.waterfront : r.neutral;
  const moisture = clamp(finite(climate?.moisture, wet));
  const warmth = clamp(1 - finite(climate?.temperature, 0) / r.coldLimit);
  const traffic = clamp(finite(context?.rank ?? site.plan?.profile?.rank, 2) / r.rankMax);
  const care = clamp(finite(building.grammar?.maintenance, r.quality));
  const craftFinish = finishFor(building, {
    cultureSeed: context?.cultureSeed ?? site.settlement?.cultureKey,
    ancestry: context?.ancestry ?? site.settlement?.primaryAncestry,
    moisture, moss: moisture * warmth * (1-care),
    quality: lerp([care, traffic], r.townQuality),
    wear: lerp([1-care, traffic], r.townWear),
  });
  return { ...building, craftFinish };
}

/** Resolve one immutable recipe from canonical data. No camera, current weather or draw order. */
export function interiorFinish(building, context, { frame, timber, finish: f }) {
  const { x, z, pad, kind, variant, grammar } = building;
  const seed = hashInts(context.seed, Math.round(x * 1000), Math.round(z * 1000), textHash(kind), variant);
  const random = seeded(seed);
  const climate = context.sample(building);
  const fallback = context.wetland ? f.wetlandMoisture : context.port ? f.waterMoisture : f.neutralMoisture;
  const moisture = clamp(finite(climate?.moisture, fallback));
  const temperature = finite(climate?.temperature, 0);
  const [low, high] = f.highland;
  const altitude = clamp((finite(pad, low) - low) / (high - low));
  const urban = clamp(finite(context.rank, 0) / f.townRankMax);
  const care = clamp(finite(grammar?.maintenance, f.baseMaintenance));
  const quality = lerp([care, urban], f.sizeQualityShare);
  const dirt = (1 - care) * lerp([1, moisture], f.dampDirtShare);
  const wear = lerp([1 - care, urban], f.trafficWearShare);
  const moss = clamp((moisture - f.mossStart) / (1 - f.mossStart)) * (1 - care)
    * clamp((temperature - f.coldLimit) / -f.coldLimit);
  const style = Object.hasOwn(f.traditions, context.ancestry) ? f.traditions[context.ancestry] : f.traditions.default;
  const shares = f.massShares;
  const mass = clamp(style.mass * shares.tradition + altitude * shares.elevation
    + seeded(context.cultureSeed)() * shares.culture + random() * shares.individual);
  const finish = lerp(f.craftsmanship, quality);
  const count = Math.round(lerp(f.stoneCourses, 1 - mass));
  const weights = Array.from({ length: count }, () => lerp(f.courseVariation, random()));
  const total = weights.reduce((sum, w) => sum + w, 0);
  const oak = tint(frame.oak, style.wood, lerp(f.timberTint, random()) * (1 - dirt * f.dirtDarkening));
  const stone = { ...frame.stone, courses: weights.map(w => frame.dado * w / total),
    width: lerp(f.plinthWidth, mass), cut: frame.stone.cut * finish,
    rock: tint(frame.stone.rock, style.stone, 1 - moisture * f.dampDarkening),
    mortar: tint(frame.stone.mortar, style.stone, 1 - dirt * f.dirtDarkening),
    moss, mossTint: f.mossTint, dirt: dirt * f.dirtDarkening };
  const profile = { ...frame.profile, bow: frame.profile.bow * finish, twist: frame.profile.twist * finish,
    taper: frame.profile.taper * finish, bevel: frame.profile.bevel * finish };
  return {
    seed, moisture, altitude, quality, dirt, moss, wear,
    timber: { ...timber, frame: oak, oak: tint(timber.oak, style.wood, 1 - dirt * f.dirtDarkening),
      edgeWear: timber.edgeWear * finish },
    frame: { ...frame, profile, oak, stone, post: lerp(f.postWidth, mass), maxBay: lerp(f.baySpan, 1 - mass),
      pitch: lerp(f.joistPitch, 1 - mass), door: { ...frame.door, bevel: frame.door.bevel * finish,
        wear: wear * f.wearLightening }, window: { ...frame.window, width: lerp(f.windowWidth, mass) } },
  };
}

export function validateFinish(f) {
  const unit = n => Number.isFinite(n) && n >= 0 && n <= 1;
  const positive = n => Number.isFinite(n) && n > 0;
  const ordered = pair => pair?.length === 2 && pair.every(positive) && pair[1] >= pair[0];
  const shares = f.massShares;
  const weights = [shares.tradition, shares.elevation, shares.culture, shares.individual];
  if (!weights.every(unit) || Math.abs(weights.reduce((a, x) => a + x, 0) - 1) > 1e-6
    || ![f.neutralMoisture, f.wetlandMoisture, f.waterMoisture, f.baseMaintenance, f.sizeQualityShare, f.dampDirtShare,
      f.trafficWearShare, f.wearLightening, f.dirtDarkening, f.dampDarkening, f.mossStart, ...f.mossTint].every(unit)
    || !(f.mossStart < 1 && f.coldLimit < 0 && f.coldLimit >= -1 && f.mossTint.length === 3)
    || ![f.minWall, f.minWindowWidth, f.maxFrameSpan, f.townRankMax].every(positive)
    || ![f.stoneCourses, f.courseVariation, f.plinthWidth, f.postWidth, f.baySpan, f.joistPitch, f.windowWidth, f.timberTint].every(ordered)
    || !f.stoneCourses.every(Number.isInteger) || f.stoneCourses[1] > 8 || !f.craftsmanship.every(positive)
    || !f.highland.every(Number.isFinite) || !(f.highland[1] > f.highland[0]) || !f.traditions.default) {
    throw new Error('Invalid interior finish parameters');
  }
  for (const { mass, stone, wood } of Object.values(f.traditions)) {
    if (!unit(mass) || ![stone, wood].every(rgb => rgb?.length === 3 && rgb.every(positive))) {
      throw new Error('Invalid interior tradition');
    }
  }
}
