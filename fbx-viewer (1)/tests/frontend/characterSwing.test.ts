import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { ModelSwing, SWING_KEY, Swing, newHolder, readSwing, swingingBones, type Holder, type LooseChain, type SwingRig, type Triple } from '../../runtime/swing';
import { DEFAULT_SPRING_BONES, springBoneMatcher } from '../../runtime/springBones';
import { fitItem } from '../../utils/character/fit';
import { jewelleryOf } from '../../utils/character/jewellery';
import { CharacterKit } from '../../utils/character/kit';
import { movementClips } from '../../utils/character/movementClips';
import { buildOf } from '../../utils/character/movements';
import { readPiercings } from '../../utils/character/piercings';
import { NATURAL_SWAY, readRecipe, startingRecipe } from '../../utils/character/recipe';
import { characterSkeleton } from '../../utils/character/skeleton';
import { MOST_SOFT_BONES, heldOf, softParts, softPlan, swingRig, swingingHair } from '../../utils/character/softParts';
import { DEFAULT_MACROS } from '../../utils/character/body';

/** A lock of three bones, 10 cm each, hanging straight down from a holder. */
const lock = (more: Partial<LooseChain> = {}): LooseChain => ({
  holder: 0, firm: 0.5, damp: 2, air: 1, down: [0, -1, 0], end: [0, -0.1, 0], solids: [],
  bones: [0, 1, 2].map((bone) => ({ at: [0, bone ? -0.1 : 0, 0] as Triple, turn: [0, 0, 0, 1] as const })),
  ...more,
});
const holderAt = (x = 0, y = 2, z = 0): Holder => Object.assign(newHolder(), { at: new THREE.Vector3(x, y, z) });
/** Where a chain of `lock`'s ends. */
const endOf = (swing: Swing, end: Triple = [0, -0.1, 0]): THREE.Vector3 => {
  const { at, turn } = swing.boneAt(0, 2);
  return new THREE.Vector3(...end).applyQuaternion(turn).add(at);
};

describe('swinging', () => {
  it('leaves a lock as it was made while what holds it is still, even one made bent', () => {
    const bent = lock({ bones: [{ at: [0, 0, 0], turn: [0, 0, 0, 1] }, { at: [0.06, -0.08, 0], turn: [0, 0, 0, 1] }, { at: [0, -0.1, 0], turn: [0, 0, 0, 1] }], end: [-0.05, -0.06, 0.05] });
    const swing = new Swing([bent], [], 1);
    swing.settle([holderAt()]);
    for (let frame = 0; frame < 240; frame += 1) swing.update(1 / 60, [holderAt()]);
    expect(endOf(swing, bent.end).distanceTo(new THREE.Vector3(0.01, 2 - 0.24, 0.05))).toBeLessThan(0.004);
    expect(swing.swings).toBe(false);
  });

  it('trails what moves, keeps its length and comes to rest under it again', () => {
    const swing = new Swing([lock()], [], 1);
    swing.settle([holderAt()]);
    for (let frame = 1; frame <= 12; frame += 1) {
      swing.update(1 / 60, [holderAt(frame * 0.03)]);
      for (const bone of [0, 1]) expect(swing.boneAt(0, bone).at.distanceTo(swing.boneAt(0, bone + 1).at)).toBeCloseTo(0.1, 6);
    }
    expect(endOf(swing).x).toBeLessThan(0.36 - 0.05);
    expect(swing.swings).toBe(true);
    for (let frame = 0; frame < 480; frame += 1) swing.update(1 / 60, [holderAt(0.36)]);
    expect(endOf(swing).x).toBeCloseTo(0.36, 2);
    expect(swing.swings).toBe(false);
  });

  it('swings much the same however often it is drawn, and never wildly', () => {
    const ends = [30, 60, 144].map((rate) => {
      const swing = new Swing([lock()], [], 1);
      swing.settle([holderAt()]);
      let farthest = 0;
      for (let frame = 1; frame <= rate * 2; frame += 1) {
        // Bounced as hard as by a run.
        const time = frame / rate;
        swing.update(1 / rate, [holderAt(0, 2 + 0.04 * Math.sin(time * 19), 0.05 * Math.sin(time * 9.5))]);
        farthest = Math.max(farthest, Math.abs(endOf(swing).z));
      }
      expect(farthest).toBeLessThan(0.25);
      return endOf(swing);
    });
    expect(ends[0].distanceTo(ends[1])).toBeLessThan(0.05);
    expect(ends[2].distanceTo(ends[1])).toBeLessThan(0.03);
  });

  it('streams in the wind, stays out of the body, and is put along with what is put elsewhere', () => {
    const reach = 0.12;
    // A post right behind it, and wind towards the post.
    const swing = new Swing([lock({ solids: [{ solid: 0, reach: [reach, reach, reach] }] })], [{ holder: 0, from: [0, -1, -0.15], to: [0, 0, -0.15], radius: 0.1 }], 1);
    swing.settle([holderAt()]);
    for (let frame = 0; frame < 240; frame += 1) swing.update(1 / 60, [holderAt()], (_x, _y, _z, out) => Object.assign(out, { x: 0, y: 0, z: -12 }));
    const end = endOf(swing);
    expect(end.z).toBeLessThan(-0.01);
    expect(Math.hypot(end.x, end.z + 0.15)).toBeGreaterThan(reach - 0.004);
    swing.update(1 / 60, [holderAt(40)]);
    expect(endOf(swing).distanceTo(new THREE.Vector3(40, 1.7, 0))).toBeLessThan(1e-6);
  });

  it('holds up what stands on its holder as well as what hangs from it', () => {
    const up = lock({ firm: 4, bones: [0, 1, 2].map((bone) => ({ at: [0, bone ? 0.1 : 0, 0] as Triple, turn: [0, 0, 0, 1] as const })), end: [0, 0.1, 0] });
    const swing = new Swing([up], [], 1);
    swing.settle([holderAt()]);
    for (let frame = 0; frame < 120; frame += 1) swing.update(1 / 60, [holderAt()]);
    expect(endOf(swing, up.end).distanceTo(new THREE.Vector3(0, 2.3, 0))).toBeLessThan(0.002);
  });

  it('has a tail sway and an ear flick by themselves, both as long as time goes on', () => {
    const [sways, flicks] = [false, true].map((ear) => {
      const swing = new Swing([lock({ firm: 3, damp: 5, life: { side: [1, 0, 0], by: 0.15, every: 3, lag: 0.05, ...(ear && { flicks: true as const }) } })], [], 1);
      swing.settle([holderAt()]);
      let [least, most, still] = [0, 0, 0];
      for (let frame = 0; frame < 60 * 30; frame += 1) {
        swing.update(1 / 60, [holderAt()]);
        const { x } = endOf(swing);
        [least, most] = [Math.min(least, x), Math.max(most, x)];
        if (Math.abs(x) < 0.002) still += 1;
      }
      expect(swing.swings).toBe(true);
      expect(Math.max(-least, most)).toBeLessThan(0.15);
      return { least, most, still: still / (60 * 30) };
    });
    expect(sways.least).toBeLessThan(-0.01);
    expect(sways.most).toBeGreaterThan(0.01);
    expect(sways.still).toBeLessThan(0.3);
    expect(flicks.most).toBeGreaterThan(0.01);
    expect(flicks.still).toBeGreaterThan(0.6);
    // Held in a pose, nothing moves.
    const held = new Swing([lock({ life: { side: [1, 0, 0], by: 0.15, every: 3, lag: 0.05 } })], [], 1);
    held.settle([holderAt()]);
    for (let frame = 0; frame < 60; frame += 1) held.update(1 / 60, [holderAt()], null, false);
    expect(held.swings).toBe(false);
    expect(Math.abs(endOf(held).x)).toBeLessThan(1e-6);
  });
});

/** A model of a head with a lock on it, so many units to a metre, carrying how it swings. */
const model = (units = 1): THREE.Group => {
  const root = new THREE.Group();
  const head = Object.assign(new THREE.Bone(), { name: 'Head' });
  head.position.set(0, 1.7 * units, 0);
  root.add(head);
  let above: THREE.Object3D = head;
  const { bones, end, down, firm, damp, air } = lock();
  const rig: SwingRig = { version: 1, solids: [], chains: [{ bones: bones.map((bone, index) => ({ ...bone, at: bone.at.map((value) => value * units) as unknown as Triple, name: `Hair_1_${index + 1}` })), end: end.map((value) => value * units) as unknown as Triple, down, firm, damp, air, solids: [] }] };
  for (const { name, at } of rig.chains[0].bones) {
    const bone = Object.assign(new THREE.Bone(), { name });
    bone.position.set(...at);
    above.add(bone);
    above = bone;
  }
  root.userData[SWING_KEY] = JSON.parse(JSON.stringify(rig));
  return root;
};

describe('a model that carries its swing', () => {
  it('swings wherever it is shown, in metres or centimetres, and goes back to how it was made', () => {
    for (const units of [1, 100]) {
      const root = model(units);
      root.scale.setScalar(1 / units);
      const swing = ModelSwing.of(root)!;
      const first = root.getObjectByName('Hair_1_1')!;
      swing.update(1 / 60, null);
      for (let frame = 1; frame <= 10; frame += 1) {
        root.position.x = frame * 0.03;
        swing.update(1 / 60, null);
      }
      expect(first.quaternion.angleTo(new THREE.Quaternion())).toBeGreaterThan(0.1);
      swing.restore();
      expect(first.quaternion.angleTo(new THREE.Quaternion())).toBeCloseTo(0, 6);
    }
    expect([...swingingBones(model())]).toEqual(['Hair_1_1', 'Hair_1_2', 'Hair_1_3']);
  });

  it('is not swung by what cannot be read, or names bones it has not', () => {
    const broken = (change: (rig: SwingRig & Record<string, unknown>) => void): THREE.Group => {
      const root = model();
      change(root.userData[SWING_KEY]);
      return root;
    };
    expect(readSwing(model())).not.toBeNull();
    expect(readSwing(new THREE.Group())).toBeNull();
    for (const change of [
      (rig) => { (rig as { version: number }).version = 2; },
      (rig) => { rig.chains[0].firm = Number.NaN; },
      (rig) => { rig.chains[0].damp = -1; },
      (rig) => { rig.chains[0].solids = [{ solid: 3, reach: [1] }]; },
      (rig) => { rig.chains[0].bones[1] = 'Hair' as never; },
      (rig) => { rig.chains = Array.from({ length: 100 }, () => rig.chains[0]); },
      (rig) => { (rig as Record<string, unknown>).chains = null; },
    ] as ((rig: SwingRig & Record<string, unknown>) => void)[]) expect(readSwing(broken(change))).toBeNull();
    expect(ModelSwing.of(broken((rig) => { rig.chains[0].bones[2].name = 'Tail'; }))).toBeNull();
    // Bones that do not hang from each other are no chain.
    expect(ModelSwing.of(broken((rig) => { rig.chains[0].bones.reverse(); }))).toBeNull();
  });

  it('has the Spring Bones words find an ear, but not in a forearm', () => {
    const loose = springBoneMatcher(DEFAULT_SPRING_BONES);
    for (const name of ['Ear_L', 'LeftEar', 'hair01', 'Ponytail_02', 'mixamorig:HairBack', 'neck_tie']) expect(loose(name)).toBe(true);
    for (const name of ['LeftForeArm', 'mixamorig:RightForeArm', 'forearm.L', 'LeftHand']) expect(loose(name)).toBe(false);
  });
});

describe('what is loose on a character', () => {
  let kit: CharacterKit;
  beforeAll(() => {
    const bytes = gunzipSync(readFileSync(resolve(__dirname, '../../data/character/body.kit')));
    kit = new CharacterKit(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  });

  it('is found in every style long or full enough, held whole by bones it has room for', () => {
    for (const item of kit.items.filter(({ kind }) => kind === 'hair')) {
      const plan = softPlan(kit, item);
      expect(Boolean(plan)).toBe(swingingHair(item.id));
      if (!plan) continue;
      const bones = plan.chains.reduce((sum, { spots }) => sum + spots.length - 1, 0);
      const last = plan.first + bones;
      expect(last).toBeLessThan(kit.bones.length + MOST_SOFT_BONES + 1);
      const { bones: held, weights } = heldOf(kit, item);
      let loose = 0;
      for (let vertex = 0; vertex < item.vertexCount; vertex += 1) {
        let sum = 0;
        for (let slot = vertex * 4; slot < vertex * 4 + 4; slot += 1) {
          sum += weights[slot];
          if (!weights[slot] || held[slot] < kit.bones.length) continue;
          loose += 1;
          if (held[slot] < plan.first || held[slot] >= last) throw new Error(`${item.id} hangs on a bone that is not there.`);
        }
        if (Math.abs(sum - 1) > 1e-4) throw new Error(`${item.id} is not wholly held.`);
      }
      expect(loose).toBeGreaterThan(20);
    }
    expect(swingingHair(null)).toBe(false);
  }, 60_000);

  it('has earrings hang from their holes, each on its own side, and studs not', () => {
    const jewel = { finish: 'gold', cut: 'round', stone: '#ffffff', size: 0.8, thick: 0.5, fresh: 0 };
    const worn = (kind: string) => readPiercings({ 'lobe-l': { ...jewel, jewel: kind }, 'lobe-r': { ...jewel, jewel: kind } });
    const recipe = { ...startingRecipe('female'), piercings: worn('drop') };
    const drops = jewelleryOf(kit, recipe.piercings, kit.basePositions, null)!;
    const { chains } = softPlan(kit, drops)!;
    expect(chains.map(({ name }) => name).sort()).toEqual(['Earring lobe-l', 'Earring lobe-r']);
    expect(chains[0].meets.includes('LeftCheek')).toBe(chains[0].name.endsWith('-l'));
    expect(softPlan(kit, jewelleryOf(kit, worn('ball'), kit.basePositions, null)!)).toBeNull();
  }, 30_000);

  it('goes into the saved clips, which come round, and into what the model carries', () => {
    const item = kit.item('hair-ponytail')!;
    const skeleton = characterSkeleton(kit, kit.basePositions);
    const parts = softParts(kit, [{ item, positions: fitItem(item, kit.basePositions) }], kit.basePositions, skeleton)!;
    let floor = Infinity;
    for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) floor = Math.min(floor, kit.basePositions[vertex * 3 + 1]);
    const clips = movementClips(kit, kit.basePositions, skeleton, buildOf(DEFAULT_MACROS, skeleton, floor), parts);
    const run = clips.find(({ name }) => name === 'Run')!;
    const loose = run.turns.slice(skeleton.joints.length);
    expect(loose).toHaveLength(parts.loose[0].bones.length);
    for (const keys of loose) {
      expect(keys).toHaveLength(run.times.length * 4);
      keys.slice(-4).forEach((value, at) => expect(Math.abs(value)).toBeCloseTo(Math.abs(keys[at]), 5));
    }
    const root = new THREE.Group();
    root.userData[SWING_KEY] = JSON.parse(JSON.stringify(swingRig(parts, (chain, bone) => `Hair_${chain}_${bone}`)));
    expect(readSwing(root)?.chains[0].bones).toHaveLength(loose.length);
  }, 30_000);

  it('swings as much as the recipe says, a natural amount unless it says', () => {
    const item = kit.item('hair-ponytail')!;
    const skeleton = characterSkeleton(kit, kit.basePositions);
    const worn = [{ item, positions: fitItem(item, kit.basePositions) }];
    const [stiff, natural, free] = [0, NATURAL_SWAY, 1].map((sway) => softParts(kit, worn, kit.basePositions, skeleton, sway)!.loose[0]);
    expect(stiff.firm).toBeGreaterThan(natural.firm * 4);
    expect(free.firm).toBeLessThan(natural.firm);
    expect(readRecipe(kit, { ...startingRecipe('female'), sway: undefined }).sway).toBe(NATURAL_SWAY);
    expect(readRecipe(kit, { ...startingRecipe('female'), sway: 7 }).sway).toBe(1);
  });
});
