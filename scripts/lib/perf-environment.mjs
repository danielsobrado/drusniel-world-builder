import { arch, release, type, version } from 'node:os';

export const PERF_CHROMIUM_GPU_ARGS = Object.freeze([
  '--enable-unsafe-webgpu',
  '--ignore-gpu-blocklist',
  '--use-angle=default',
  '--enable-gpu-rasterization',
  '--disable-gpu-vsync',
  '--disable-frame-rate-limit',
  // A laptop with integrated and discrete GPUs otherwise hands WebGPU the integrated
  // one (measured: Intel gen-12lp instead of the RTX 5050). One GPU: no effect.
  '--force_high_performance_gpu',
]);

/**
 * Launch options for QA browsers: `QA_BROWSER_CHANNEL=chrome` (or `msedge`) runs the
 * installed browser where Playwright's own Chromium cannot start, as on the RTX 5050
 * laptop (Windows refuses its chrome.exe with a side-by-side configuration error).
 * `QA_BROWSER_PATH` names the browser's file instead, where neither is installed.
 */
export function qaBrowserLaunchOptions(env = process.env) {
  const executablePath = env.QA_BROWSER_PATH?.trim();
  if (executablePath) return { executablePath };
  const channel = env.QA_BROWSER_CHANNEL?.trim();
  return channel ? { channel } : {};
}

export async function readPerfEnvironment(browser) {
  const session = await browser.newBrowserCDPSession();
  try {
    const { gpu } = await session.send('SystemInfo.getInfo');
    const device = gpu.devices?.[0];
    if (!device) return null;
    return {
      os: { type: type(), release: release(), version: version(), arch: arch() },
      browser: browser.version(),
      gpu: {
        vendorId: device.vendorId,
        deviceId: device.deviceId,
        subSysId: device.subSysId ?? null,
        name: device.deviceString ?? null,
        driver: device.driverVersion ?? null,
        renderer: gpu.auxAttributes?.glRenderer ?? null,
      },
    };
  } finally {
    await session.detach();
  }
}

export function perfEnvironmentFingerprint(environment) {
  if (!environment?.browser || !environment.os?.release || !environment.gpu?.driver || !environment.gpu.renderer) return null;
  const { os, browser, gpu } = environment;
  return JSON.stringify([
    os.type, os.release, os.version, os.arch, browser,
    gpu.vendorId, gpu.deviceId, gpu.subSysId, gpu.name, gpu.driver, gpu.renderer,
  ]);
}
