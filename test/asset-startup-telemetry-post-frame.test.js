import test from 'node:test';
import assert from 'node:assert/strict';
import { AssetStartupTelemetry } from '../src/editor/performance/AssetStartupTelemetry.js';

test('markFrame records first frame, post-frame hitches and full terrain time', () => {
  let now = 1000;
  const telemetry = new AssetStartupTelemetry({ clock: () => now });
  telemetry.markFrame();
  for (const step of [16, 16, 120, 16]) { now += step; telemetry.markFrame(); }
  now = 4000; telemetry.markFullTerrain();
  now = 12000; telemetry.markFrame();
  now = 12016; telemetry.markFrame(); // past the window: ignored
  const report = telemetry.getReport();
  assert.equal(report.navigationToFirstFrameMs, 1000);
  assert.equal(report.navigationToFullTerrainMs, 4000);
  assert.equal(report.postFirstFrame.complete, true);
  assert.equal(report.postFirstFrame.frames, 5);
  assert.equal(report.postFirstFrame.hitches, 2);
  assert.equal(report.postFirstFrame.maxFrameMs, 11000 - 168);
});
