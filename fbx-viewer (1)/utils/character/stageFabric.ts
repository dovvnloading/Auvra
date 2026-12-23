import { FabricSimulation, FabricSurface } from '../../runtime/fabric';
import type { CharacterKit, KitItem } from './kit';
import { KIT_METRES } from './skeleton';
import { vertexNormals } from './surface';
import { wornFabrics, type WornCloth, type WornFabrics } from './wornFabric';

/**
 * The cloth of a character on the stage: what hangs free of its clothes, simulated (runtime/fabric.ts) as it moves.
 * The simulation is in metres, stood on the floor, and the stage in the kit's decimetres from where the character was made.
 */

/** So long, in seconds, cloth is let hang before it is first seen; and slower than this, in metres a second, it is at rest. */
const HANGS_FOR = 0.5;
const AT_REST = 0.03;
const PICTURE = 1 / 60;

/** What lies on the cloth of one garment, with the places and facings of all its vertices, of which only those on the cloth are written. */
export interface LaidCloth {
  vertices: Uint32Array;
  /** The corners of its surface that are on the cloth. */
  corners: Uint32Array;
  places: Float32Array;
  facings: Float32Array;
}

export class StageFabric {
  /** By add-on id. */
  readonly laid = new Map<string, LaidCloth & { surface: FabricSurface }>();
  private readonly worn: WornFabrics;
  private readonly simulation: FabricSimulation;
  private readonly moves: Float32Array;
  private hangs = false;

  private constructor(worn: WornFabrics, clothes: readonly WornCloth[]) {
    this.worn = worn;
    this.simulation = new FabricSimulation(worn.fabrics);
    this.moves = new Float32Array(worn.bones.length * 12);
    for (const { item, on } of worn.laid) {
      const { positions } = clothes.find((cloth) => cloth.item === item)!;
      const free = new Uint8Array(item.vertexCount);
      for (const vertex of on.vertices) free[vertex] = 1;
      this.laid.set(item.id, {
        vertices: on.vertices,
        corners: Uint32Array.from([...item.surface.corners.keys()].filter((corner) => free[item.surface.corners[corner]])),
        places: new Float32Array(positions.length),
        facings: new Float32Array(positions.length),
        surface: new FabricSurface(this.simulation, on, positions.map((value) => value * KIT_METRES), vertexNormals(item.surface, positions, item.vertexCount)),
      });
    }
  }

  /** The cloth of what a character standing as made wears, or null for none. */
  static of(kit: CharacterKit, clothes: readonly WornCloth[], body: Float32Array): StageFabric | null {
    const worn = wornFabrics(kit, clothes, body);
    return worn && new StageFabric(worn, clothes);
  }

  /** Whether it still moves. */
  get swings(): boolean {
    return this.simulation.speed > AT_REST;
  }

  /**
   * Goes on by the seconds that have passed while the character went ahead at a pace, in metres a second, or if none have
   * lets it hang; `moves` are those of the kit's bones, and `lift` how far up all of it is, in metres. `before` is the cloth
   * it is in place of: what is cut alike hangs on as that did.
   */
  go(moves: Float32Array, lift: number, passed?: { seconds: number; pace: number }, before: StageFabric | null = null): void {
    const { simulation, worn, moves: own } = this;
    worn.bones.forEach((bone, index) => {
      for (let at = 0; at < 12; at += 1) own[index * 12 + at] = moves[bone * 12 + at] * (at % 4 === 3 ? KIT_METRES : 1);
      own[index * 12 + 7] += lift;
    });
    // It goes ahead where it stands: the air comes to meet it instead.
    const air = [0, 0, -(passed?.pace ?? 0)] as const;
    if (!this.hangs) {
      simulation.put(own);
      if (before) simulation.takeOver(before.simulation, worn.laid.map(({ item }) => before.worn.laid.findIndex((one) => one.item.id === item.id)));
    }
    if (passed && (this.hangs || before)) simulation.go(passed.seconds, own, air, 0);
    else for (let time = 0; time < HANGS_FOR; time += PICTURE) simulation.go(PICTURE, own, air, 0);
    this.hangs = true;
    const into = [1 / KIT_METRES, 0, 0, 0, 0, 1 / KIT_METRES, 0, -lift / KIT_METRES, 0, 0, 1 / KIT_METRES, 0];
    for (const { surface, places, facings } of this.laid.values()) surface.write(places, facings, own, into);
  }
}

/** Whether some of an add-on hangs free as cloth. */
export const hangsFree = (item: KitItem): boolean => Boolean(item.loosely?.net);
