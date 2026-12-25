import type { Body, CollisionMode, IntegratorType } from '../engine/types.ts';
import type { CosmosEngine, Vec3D } from './CosmosEngine.ts';

export interface SavedUniverseState {
  version: 1;
  savedAt: string;
  camPos: Vec3D;
  globalSpeedMult: number;
  regions: Array<{
    id: string;
    integrator: IntegratorType;
    collisionMode: CollisionMode;
    relativistic1PN: boolean;
    stellarEvolutionEnabled: boolean;
    simTime: number;
    bodies: Body[];
  }>;
}

export function serializeCosmos(cosmos: CosmosEngine, camPos: Vec3D): SavedUniverseState {
  return {
    version: 1,
    savedAt: new Date().toISOString(),
    camPos: { ...camPos },
    globalSpeedMult: cosmos.globalSpeedMult,
    regions: cosmos.regions.map((r) => ({
      id: r.id,
      integrator: r.world.config.integrator,
      collisionMode: r.world.config.collisionMode,
      relativistic1PN: r.world.config.relativistic1PN,
      stellarEvolutionEnabled: r.world.config.stellarEvolutionEnabled,
      simTime: r.world.simTime,
      // Only persist massive/named bodies so JSON stays super compact!
      bodies: r.world.bodies.filter((b) => b.alive && !b.isTestParticle).map((b) => ({ ...b, trail: [] })),
    })),
  };
}

export function applySavedCosmos(cosmos: CosmosEngine, data: SavedUniverseState): boolean {
  if (!data || data.version !== 1 || !Array.isArray(data.regions)) return false;
  cosmos.globalSpeedMult = data.globalSpeedMult ?? 1;
  for (const rs of data.regions) {
    const reg = cosmos.getRegion(rs.id);
    if (!reg) continue;
    const preservedParticles = reg.world.bodies.filter((b) => b.isTestParticle);
    reg.world.bodies = [...rs.bodies.map((b) => ({ ...b, trail: [] })), ...preservedParticles];
    reg.world.config.integrator = rs.integrator;
    reg.world.config.collisionMode = rs.collisionMode;
    reg.world.config.relativistic1PN = rs.relativistic1PN;
    reg.world.config.stellarEvolutionEnabled = rs.stellarEvolutionEnabled;
    reg.world.simTime = rs.simTime;
    reg.world.resetEnergyBaseline();
  }
  return true;
}

export function downloadJSON(filename: string, obj: unknown): void {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function captureCanvasPNG(canvas: HTMLCanvasElement, filename = 'cosmos-capture.png'): void {
  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
}
