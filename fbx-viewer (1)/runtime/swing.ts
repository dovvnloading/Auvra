import * as THREE from 'three';
import type { WindVec } from './wind';

/**
 * SWING
 *
 * Has a model's loose parts (long hair, earrings, a skirt, a tie) hang and swing by their weight as what they hang from
 * moves, trail in the air, stream in the wind and come to rest again, without going through the body. A model says which
 * of its bones are loose and how they swing in its own data (`SWING_KEY`), as the character creator writes it, so it
 * swings wherever it is shown with nothing to set up. Bones of any other model swing by the Spring Bones component
 * (springBones.ts).
 *
 * A chain is worked out from what it hangs from down. Each of its bones keeps its length and its momentum, is pulled
 * down by its weight and back to the shape it was made in, slowed by the air, and pushed out of the body's solids; what
 * keeps a bone at its length pulls on the one it hangs from in turn, without which the end would crack like a whip.
 * What holds it in shape as made is part of the shape: standing still as made, nothing moves.
 */

/** Where a model keeps its swing, among its root's data. */
export const SWING_KEY = 'auvraSwing';

export type Triple = readonly [number, number, number];
export type Four = readonly [number, number, number, number];

/** A part of the body nothing goes into: everything nearer than its radius to a line, in a bone's space. */
export interface SwingSolid { bone: string; from: Triple; to: Triple; radius: number }

/** A bone as made: where it is and how it is turned in the space of the one it hangs from. */
export interface LooseBone { at: Triple; turn: Four }
export interface SwingBone extends LooseBone { name: string }

/** What a chain does by itself: a tail sways, an ear flicks. */
export interface SwingLife {
  /** Which way it goes, in the space of what the chain hangs from, and how far each bone turns that way, in radians. */
  side: Triple;
  by: number;
  /** How many seconds it takes there and back, and how many such each bone is behind the one before. */
  every: number;
  lag: number;
  /** It keeps still but for a quick flick now and then: one in each `every`, sooner or later. */
  flicks?: true;
}

/** Bones that swing, each hanging from the one before, the first from a bone that does not swing. */
export interface SwingChain {
  bones: SwingBone[];
  /** Where the last bone ends, in its space. */
  end: Triple;
  /** Which way is down, as the model was made, in the space of what the chain hangs from. */
  down: Triple;
  /** How it springs back to its shape, in swings a second; 0 for not at all. */
  firm: number;
  /** How fast its own swinging dies down, and how fast the air slows it: the share of it lost a second, as a rate. */
  damp: number;
  air: number;
  /** The solids it may meet, by number, and how near one each of its bones' ends may come to it: no nearer than as made. */
  solids: { solid: number; reach: number[] }[];
  life?: SwingLife;
}

export interface SwingRig { version: 1; solids: SwingSolid[]; chains: SwingChain[] }

/** Where a bone that does not swing is in the world, how it is turned, and how large its space is. */
export interface Holder { at: THREE.Vector3; turn: THREE.Quaternion; scale: number }

export const newHolder = (): Holder => ({ at: new THREE.Vector3(), turn: new THREE.Quaternion(), scale: 1 });

/** A chain ready to swing: what holds it and what it may meet, by their numbers among the holders. */
export interface LooseChain extends Omit<SwingChain, 'bones'> { holder: number; bones: readonly LooseBone[] }
export interface LooseSolid extends Omit<SwingSolid, 'bone'> { holder: number }

export type SwingWind = (x: number, y: number, z: number, out: WindVec) => WindVec;

const GRAVITY = 9.81;
/** The longest step taken at once, in seconds, and the most of them for one picture. */
const LONGEST_STEP = 1 / 110;
const MOST_STEPS = 8;
/** Longer than this between pictures is not swung through. */
const LONGEST_FRAME = 0.1;
/** What it hangs from going further than this at once, in metres, and that much faster than anything goes, in metres a second, was put there: the chain is put there with it. */
const PUT_ELSEWHERE = 0.75;
const FASTEST = 60;
/** How much of what a bone hangs with it hands to the one above it: a little less than all, so nothing builds up. */
const HANDED_UP = 0.9;
/** The most a bone turns from its shape: a chain's first, by which it swings, and the rest, by which it bends. As cosine and sine. */
const MOST_TURNS = [1.05, 0.5].map((most) => [Math.cos(most), Math.sin(most)] as const);
/** How much of its sliding a part loses at each step it lies against a solid. */
const RUB = 0.12;
/** Slower than this, in metres a second, is at rest. */
const AT_REST = 0.015;

interface Link {
  /** Where the bone is in the space of the one it hangs from, how it is turned there, and where it ends in its own. */
  at: THREE.Vector3;
  rest: THREE.Quaternion;
  way: THREE.Vector3;
  length: number;
  /** What holds up its weight in the shape it was made in, in the space of what the chain hangs from. */
  held: THREE.Vector3;
  /** Where it ends now, how fast that moves, and how the bone is turned, in the world and in the space of the one it hangs from. */
  place: THREE.Vector3;
  speed: THREE.Vector3;
  /** What the one below pulled it by at the step before, as speed. */
  pulled: THREE.Vector3;
  turn: THREE.Quaternion;
  local: THREE.Quaternion;
  /** Where it begins now. */
  start: THREE.Vector3;
}

interface Chain extends Pick<LooseChain, 'holder' | 'firm' | 'damp' | 'air' | 'solids' | 'life'> { links: Link[] }

/** How long a flick takes and how long what lives takes to begin, in seconds. */
const FLICK = 0.34;
const WAKES = 1.5;
/** How far to its side a chain's bone turns itself, a time after it was put there. `number` tells chains apart. */
const livelyTurn = ({ by, every, lag, flicks }: SwingLife, time: number, bone: number, number: number): number => {
  const at = time / every - bone * lag + (flicks ? number * 0.37 : 0);
  if (!flicks) return by * Math.min(1, time / WAKES) * Math.sin(Math.PI * 2 * at) * (0.7 + 0.3 * Math.sin(Math.PI * 2 * at * 0.23 + 1.7));
  const turn = Math.floor(at);
  const chance = Math.abs(Math.sin((turn + 1) * 12.9898 + number * 78.233) * 43758.5453) % 1;
  const into = ((at - turn - 0.1 - 0.75 * chance) * every) / FLICK;
  // Some of them are two at once.
  const twice = chance > 0.6 ? 2 : 1;
  return into <= 0 || into >= twice ? 0 : by * Math.sin(Math.PI * (into % 1)) ** 2;
};

const _head = new THREE.Vector3();
const _want = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _way = new THREE.Vector3();
const _next = new THREE.Vector3();
const _carried = new THREE.Vector3();
const _push = new THREE.Vector3();
const _line = new THREE.Vector3();
const _free = new THREE.Vector3();
const _pull = new THREE.Vector3();
const _stood = new THREE.Quaternion();
const _bend = new THREE.Quaternion();
const _spun = new THREE.Quaternion();
const _parent = new THREE.Quaternion();
const _wind: WindVec = { x: 0, y: 0, z: 0 };

export class Swing {
  private readonly chains: Chain[];
  private readonly solids: readonly (LooseSolid & { a: THREE.Vector3; b: THREE.Vector3 })[];
  /** The holders at the picture before, and at the step being taken and the one before it. */
  private readonly last: Holder[];
  private readonly now: Holder[];
  private readonly before: Holder[];
  private placed = false;
  /** How long it has swung since it was put where it is, and whether what lives of it does now. */
  private time = 0;
  private alive = false;
  /** How fast the fastest of it swings, against what it hangs from. */
  private fastest = 0;

  constructor(chains: readonly LooseChain[], solids: readonly LooseSolid[], holders: number) {
    this.chains = chains.map(({ bones, end, down, ...chain }) => {
      const whole = new THREE.Quaternion();
      const lies: THREE.Vector3[] = [];
      const links = bones.map((bone, index): Link => {
        const rest = new THREE.Quaternion(...bone.turn);
        whole.multiply(rest);
        const way = new THREE.Vector3(...(bones[index + 1]?.at ?? end));
        const length = way.length() || 1e-4;
        way.divideScalar(length);
        lies.push(way.clone().applyQuaternion(whole));
        return { at: new THREE.Vector3(...bone.at), rest, way, length, held: new THREE.Vector3(), place: new THREE.Vector3(), speed: new THREE.Vector3(), pulled: new THREE.Vector3(), turn: new THREE.Quaternion(), local: rest.clone(), start: new THREE.Vector3() };
      });
      // Along a bone weight only pulls, its own and that of what hangs from it; across it, or where the bone stands on what
      // is below it, something holds it.
      const weight = new THREE.Vector3();
      for (let index = links.length - 1; index >= 0; index -= 1) {
        weight.add(new THREE.Vector3(...down));
        const along = Math.max(0, weight.dot(lies[index]));
        links[index].held.copy(weight).addScaledVector(lies[index], -along);
        weight.copy(lies[index]).multiplyScalar(along * HANDED_UP);
      }
      return { ...chain, links };
    });
    this.solids = solids.map((solid) => ({ ...solid, a: new THREE.Vector3(), b: new THREE.Vector3() }));
    [this.last, this.now, this.before] = [0, 1, 2].map(() => Array.from({ length: holders }, newHolder));
  }

  /** Whether any of it is still moving against what it hangs from, or moves by itself. */
  get swings(): boolean {
    return this.fastest > AT_REST || (this.alive && this.chains.some(({ life }) => life));
  }

  /** How a chain's bone is turned in the space of the one it hangs from, as it swings now. */
  turnOf(chain: number, bone: number): THREE.Quaternion {
    return this.chains[chain].links[bone].local;
  }

  /** Where a chain's bone begins in the world, and how it is turned there. */
  boneAt(chain: number, bone: number): { at: THREE.Vector3; turn: THREE.Quaternion } {
    const { start, turn } = this.chains[chain].links[bone];
    return { at: start, turn };
  }

  /** Puts everything where it was made to be against what it hangs from, at rest. */
  reset(holders: readonly Holder[]): void {
    this.copy(holders, this.last);
    for (const chain of this.chains) {
      const holder = holders[chain.holder];
      _head.copy(holder.at);
      _parent.copy(holder.turn);
      for (const link of chain.links) {
        _head.addScaledVector(_way.copy(link.at).applyQuaternion(_parent), holder.scale);
        _parent.multiply(link.rest);
        link.start.copy(_head);
        link.turn.copy(_parent);
        link.local.copy(link.rest);
        link.place.copy(_head).addScaledVector(_way.copy(link.way).applyQuaternion(_parent), link.length * holder.scale);
        link.speed.set(0, 0, 0);
        link.pulled.set(0, 0, 0);
      }
    }
    this.placed = true;
    this.fastest = 0;
    this.time = 0;
    this.alive = false;
  }

  /** Lets everything hang where it would come to rest with its holders where they are, without showing how it gets there. */
  settle(holders: readonly Holder[]): void {
    this.reset(holders);
    for (let step = 0; step < 90; step += 1) {
      this.copy(holders, this.now);
      this.copy(holders, this.before);
      this.placeSolids();
      this.fastest = 0;
      for (const chain of this.chains) this.step(chain, 1 / 60, null, 9);
      if (step > 10 && this.fastest <= AT_REST) break;
    }
    this.fastest = 0;
  }

  /** Moves everything on by `seconds`, its holders having gone to where they are now. `alive` is whether tails and ears move by themselves meanwhile. */
  update(seconds: number, holders: readonly Holder[], wind: SwingWind | null = null, alive = true): void {
    const time = Math.min(LONGEST_FRAME, seconds);
    if (!this.placed || this.chains.some(({ holder }) => this.last[holder].at.distanceTo(holders[holder].at) > PUT_ELSEWHERE + FASTEST * time)) {
      this.reset(holders);
      return;
    }
    if (!(time > 0)) return;
    const steps = Math.min(MOST_STEPS, Math.ceil(time / LONGEST_STEP));
    this.copy(this.last, this.before);
    this.fastest = 0;
    this.alive = alive;
    for (let step = 1; step <= steps; step += 1) {
      const share = step / steps;
      holders.forEach((holder, index) => {
        const now = this.now[index];
        now.at.lerpVectors(this.last[index].at, holder.at, share);
        now.turn.slerpQuaternions(this.last[index].turn, holder.turn, share);
        now.scale = holder.scale;
      });
      this.placeSolids();
      if (step === steps) this.fastest = 0;
      if (alive) this.time += time / steps;
      for (const chain of this.chains) this.step(chain, time / steps, wind);
      this.copy(this.now, this.before);
    }
    this.copy(holders, this.last);
  }

  private copy(from: readonly Holder[], to: readonly Holder[]): void {
    for (let index = 0; index < to.length; index += 1) {
      to[index].at.copy(from[index].at);
      to[index].turn.copy(from[index].turn);
      to[index].scale = from[index].scale;
    }
  }

  private placeSolids(): void {
    for (const { holder, from, to, a, b } of this.solids) {
      const { at, turn, scale } = this.now[holder];
      a.set(...from).multiplyScalar(scale).applyQuaternion(turn).add(at);
      b.set(...to).multiplyScalar(scale).applyQuaternion(turn).add(at);
    }
  }

  private step(chain: Chain, time: number, wind: SwingWind | null, calm = 0): void {
    const holder = this.now[chain.holder];
    const before = this.before[chain.holder];
    const { scale } = holder;
    const damped = 1 - Math.exp(-(chain.damp + calm) * time);
    const slowed = 1 - Math.exp(-chain.air * time);
    const spring = (Math.PI * 2 * chain.firm * time) ** 2;
    const pulled = spring / (1 + spring);
    _spun.copy(before.turn).invert().premultiply(holder.turn);
    _head.copy(holder.at);
    _parent.copy(holder.turn);
    for (let index = 0; index < chain.links.length; index += 1) {
      const link = chain.links[index];
      const length = link.length * scale;
      _head.addScaledVector(_way.copy(link.at).applyQuaternion(_parent), scale);
      _stood.multiplyQuaternions(_parent, link.rest);
      _want.copy(link.way).applyQuaternion(_stood);
      _aim.copy(_want);
      if (chain.life && this.alive) {
        const turn = livelyTurn(chain.life, this.time, index, chain.holder + this.chains.indexOf(chain));
        if (turn) _aim.addScaledVector(_way.set(...chain.life.side).applyQuaternion(holder.turn), Math.tan(turn)).normalize();
      }
      const { place, speed } = link;
      // How fast it would go if it did not swing at all: as part of what it hangs from.
      _carried.copy(place).sub(before.at).applyQuaternion(_spun).add(holder.at).sub(place).divideScalar(time);
      speed.lerp(_carried, damped);
      if (wind) wind(place.x, place.y, place.z, _wind);
      else _wind.x = _wind.y = _wind.z = 0;
      speed.x += (_wind.x - speed.x) * slowed;
      speed.y += (_wind.y - speed.y) * slowed;
      speed.z += (_wind.z - speed.z) * slowed;
      speed.add(link.pulled);
      speed.y -= GRAVITY * time;
      speed.addScaledVector(_way.copy(link.held).applyQuaternion(holder.turn), -GRAVITY * time);
      _next.copy(place).addScaledVector(speed, time);
      // Back towards its shape, and its own length from where it hangs.
      _way.copy(_head).addScaledVector(_aim, length);
      _next.lerp(_way, pulled);
      _pull.copy(_next);
      this.keepLength(length);
      if (index) chain.links[index - 1].pulled.copy(_pull.sub(_next)).multiplyScalar(HANDED_UP / time);
      _free.subVectors(_next, _head).divideScalar(length);
      const facing = _free.dot(_want);
      const [most, aside] = MOST_TURNS[index ? 1 : 0];
      if (facing < most) {
        // As far round as it goes, the way it was going.
        _free.addScaledVector(_want, -facing);
        const across = _free.length() || 1;
        _next.copy(_head).addScaledVector(_want, length * most).addScaledVector(_free, (length * aside) / across);
      }
      speed.subVectors(_next, place).divideScalar(time);
      for (const { solid, reach } of chain.solids) {
        const near = (reach[index] ?? 0) * scale;
        if (near <= 0) continue;
        const { a, b } = this.solids[solid];
        _line.subVectors(b, a);
        const long = _line.lengthSq();
        const along = long > 0 ? Math.min(1, Math.max(0, _push.subVectors(_next, a).dot(_line) / long)) : 0;
        _push.copy(_next).sub(a).addScaledVector(_line, -along);
        const away = _push.length();
        if (away >= near || away < 1e-7) continue;
        _push.divideScalar(away);
        _next.addScaledVector(_push, near - away);
        this.keepLength(length);
        // It goes no further in and slides along, but is not thrown off.
        const into = _free.subVectors(speed, _carried).dot(_push);
        if (into < 0) speed.addScaledVector(_push, -into);
        speed.lerp(_carried, RUB);
      }
      place.copy(_next);
      link.start.copy(_head);
      this.fastest = Math.max(this.fastest, _push.subVectors(speed, _carried).length());
      _way.subVectors(_next, _head).divideScalar(length);
      link.turn.copy(_stood).premultiply(_bend.setFromUnitVectors(_want, _way));
      link.local.copy(_parent).invert().multiply(link.turn);
      _parent.copy(link.turn);
    }
  }

  /** Puts the place a bone is to end at its length from where it hangs. */
  private keepLength(length: number): void {
    _next.sub(_head);
    const away = _next.length();
    if (away > 1e-7) _next.multiplyScalar(length / away);
    else _next.copy(_want).multiplyScalar(length);
    _next.add(_head);
  }
}

/** The most bones and solids a model may ask to have swung: beyond them its data is not of our making. */
const MOST_BONES = 200;
const MOST_SOLIDS = 40;

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isTriple = (value: unknown): value is Triple => Array.isArray(value) && value.length === 3 && value.every(isNumber);
const isFour = (value: unknown): value is Four => Array.isArray(value) && value.length === 4 && value.every(isNumber);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The swing a model carries, or null if it has none that can be read. */
export const readSwing = (root: THREE.Object3D): SwingRig | null => {
  const stored: unknown = root.userData?.[SWING_KEY];
  if (!isRecord(stored) || stored.version !== 1 || !Array.isArray(stored.solids) || !Array.isArray(stored.chains) || stored.solids.length > MOST_SOLIDS) return null;
  const solids = stored.solids as unknown[];
  if (!solids.every((solid) => isRecord(solid) && typeof solid.bone === 'string' && isTriple(solid.from) && isTriple(solid.to) && isNumber(solid.radius))) return null;
  const chains = stored.chains as unknown[];
  let bones = 0;
  const readable = chains.every((chain) => {
    if (!isRecord(chain) || !Array.isArray(chain.bones) || !chain.bones.length || !Array.isArray(chain.solids)) return false;
    bones += chain.bones.length;
    return chain.bones.every((bone: unknown) => isRecord(bone) && typeof bone.name === 'string' && isTriple(bone.at) && isFour(bone.turn)) && isTriple(chain.end) && isTriple(chain.down)
      && [chain.firm, chain.damp, chain.air].every((value) => isNumber(value) && value >= 0 && value <= 100)
      && chain.solids.every((met: unknown) => isRecord(met) && Number.isInteger(met.solid) && (met.solid as number) >= 0 && (met.solid as number) < solids.length
        && Array.isArray(met.reach) && met.reach.every(isNumber))
      && (chain.life === undefined || (isRecord(chain.life) && isTriple(chain.life.side) && isNumber(chain.life.by) && Math.abs(chain.life.by) < 1 && isNumber(chain.life.every) && chain.life.every > 0.1 && isNumber(chain.life.lag)));
  });
  return readable && bones > 0 && bones <= MOST_BONES ? (stored as unknown as SwingRig) : null;
};

/** The names of a model's bones that swing by themselves. */
export const swingingBones = (root: THREE.Object3D): ReadonlySet<string> => new Set(readSwing(root)?.chains.flatMap(({ bones }) => bones.map(({ name }) => name)) ?? []);

const _size = new THREE.Vector3();

/** Swings the loose bones of a model in the scene. */
export class ModelSwing {
  private readonly swing: Swing;
  private readonly bones: readonly (readonly THREE.Object3D[])[];
  private readonly holding: readonly THREE.Object3D[];
  private readonly holders: readonly Holder[];
  private readonly rests: readonly (readonly Four[])[];

  private constructor(rig: SwingRig, chains: readonly (readonly THREE.Object3D[])[], solids: readonly THREE.Object3D[]) {
    const holding = [...new Set([...chains.map(([first]) => first.parent!), ...solids])];
    this.holding = holding;
    this.holders = holding.map(newHolder);
    this.bones = chains;
    this.rests = rig.chains.map(({ bones }) => bones.map(({ turn }) => turn));
    this.swing = new Swing(
      rig.chains.map((chain, index) => ({ ...chain, holder: holding.indexOf(chains[index][0].parent!) })),
      rig.solids.map(({ bone: _name, ...solid }, index) => ({ ...solid, holder: holding.indexOf(solids[index]) })),
      holding.length,
    );
  }

  /** What swings a model by what it carries, or null if it carries nothing, or not the bones it names. */
  static of(root: THREE.Object3D): ModelSwing | null {
    const rig = readSwing(root);
    if (!rig) return null;
    const named = new Map<string, THREE.Object3D>();
    root.traverse((node) => { if ((node as THREE.Bone).isBone && !named.has(node.name)) named.set(node.name, node); });
    const chains = rig.chains.map(({ bones }) => bones.map(({ name }) => named.get(name)));
    const solids = rig.solids.map(({ bone }) => named.get(bone));
    const whole = (list: readonly (THREE.Object3D | undefined)[]): list is THREE.Object3D[] => list.every(Boolean);
    if (!whole(solids) || !chains.every(whole)) return null;
    const hung = chains as THREE.Object3D[][];
    if (!hung.every(([first, ...rest]) => first.parent && rest.every((bone, index) => bone.parent === [first, ...rest][index]))) return null;
    return new ModelSwing(rig, hung, solids);
  }

  /** Moves the loose bones on by `seconds`, the rest of the model being posed as it is to be seen. */
  update(seconds: number, wind: SwingWind | null): void {
    this.holding.forEach((node, index) => {
      node.updateWorldMatrix(true, false);
      const { at, turn } = this.holders[index];
      node.matrixWorld.decompose(at, turn, _size);
      this.holders[index].scale = Math.abs(_size.x);
    });
    this.swing.update(seconds, this.holders, wind);
    this.bones.forEach((chain, index) => chain.forEach((bone, at) => bone.quaternion.copy(this.swing.turnOf(index, at))));
  }

  /** Puts the bones back as the model has them. */
  restore(): void {
    this.bones.forEach((chain, index) => chain.forEach((bone, at) => bone.quaternion.set(...this.rests[index][at])));
  }
}
