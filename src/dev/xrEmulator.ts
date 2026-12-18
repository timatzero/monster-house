import { XRDevice, metaQuest3 } from 'iwer';
import { SyntheticEnvironmentModule } from '@iwer/sem';

/**
 * Dev-only helper for trying the headset mode in a desktop browser.
 * Loaded only from the Vite dev server with the ?xr=emu query string.
 * It replaces navigator.xr with Meta's IWER emulator plus a synthetic room
 * that reports real floor, wall and furniture planes.
 */
export async function installXrEmulator(): Promise<void> {
  const device = new XRDevice(metaQuest3);
  device.installRuntime({ forceInstall: true });
  device.installSEM(SyntheticEnvironmentModule);
  device.primaryInputMode = 'hand';
  device.stereoEnabled = false;
  device.fovy = Math.PI / 2;
  device.position.set(0, 1.6, 0);

  const sem = device.sem;
  if (sem) {
    try {
      await sem.loadDefaultEnvironment('sunlit_living_room');
    } catch (error) {
      console.warn('XR emulator room failed to load', error);
    }
  }

  (window as unknown as { __xrEmulator?: unknown }).__xrEmulator = { device, sem };
}
