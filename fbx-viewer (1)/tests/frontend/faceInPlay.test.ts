import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { faceShapeNamed } from '../../runtime/face/faceNames';
import { FaceLife, MOODS, type FaceSettings } from '../../runtime/face/faceLife';
import { FaceRig, faceShapeCount } from '../../runtime/face/faceRig';
import { mouthOf, mouthOfText, say, setSayer, speak } from '../../runtime/face/speaking';
import { lineSpeaker } from '../../runtime/face/VoiceDriver';
import { FACE_COMPONENT, FACE_DEFAULTS, readFaceSettings } from '../../runtime/components/faceComponent';
import { normalizeDialogue } from '../../runtime/dialogue';
import { cloneCharacterModel } from '../../utils/mountedParts';
import { CARD_FRINGE_KEY, OWN_SHADE_KEY, setModelShadows, splitAlphaCards } from '../../utils/processing/ModelMaterials';

/** A mesh with shapes of these names, and nothing else to it. */
const faceOf = (...names: string[]): THREE.Mesh => {
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial());
  mesh.morphTargetDictionary = Object.fromEntries(names.map((name, index) => [name, index]));
  mesh.morphTargetInfluences = names.map(() => 0);
  return mesh;
};
const amountOf = (mesh: THREE.Mesh, name: string): number => mesh.morphTargetInfluences![mesh.morphTargetDictionary![name]];

describe('the names of a face', () => {
  it('are known however a model spells them', () => {
    expect(faceShapeNamed('jawOpen')).toBe('jawOpen');
    expect(faceShapeNamed('JawOpen')).toBe('jawOpen');
    expect(faceShapeNamed('eyeBlink_L')).toBe('eyeBlinkLeft');
    expect(faceShapeNamed('viseme_aa')).toBe('viseme_aa');
    expect(faceShapeNamed('Muscles')).toBeNull();
  });
});

describe('a face rig', () => {
  it('moves every mesh with a shape, on top of what clips do, and lets go again', () => {
    const [skin, teeth] = [faceOf('jawOpen', 'mouthSmileLeft'), faceOf('jawOpen')];
    const model = new THREE.Group().add(skin, teeth);
    const rig = new FaceRig(model);
    expect(rig.found).toBe(true);
    expect(faceShapeCount(rig)).toBe(2);
    skin.morphTargetInfluences![0] = 0.2;
    rig.move({ jawOpen: 0.3 }, { jawOpen: 0.1, mouthSmileLeft: 2 });
    expect(amountOf(skin, 'jawOpen')).toBeCloseTo(0.6);
    expect(amountOf(teeth, 'jawOpen')).toBeCloseTo(0.4);
    expect(amountOf(skin, 'mouthSmileLeft')).toBe(1);
    // Nothing has set it since: the same amount again changes nothing.
    rig.move({ jawOpen: 0.4 });
    expect(amountOf(skin, 'jawOpen')).toBeCloseTo(0.6);
    expect(amountOf(skin, 'mouthSmileLeft')).toBe(0);
    // A clip goes on.
    skin.morphTargetInfluences![0] = 0.5;
    rig.move({ jawOpen: 0.4 });
    expect(amountOf(skin, 'jawOpen')).toBeCloseTo(0.9);
    rig.release();
    expect(amountOf(skin, 'jawOpen')).toBeCloseTo(0.5);
    expect(amountOf(teeth, 'jawOpen')).toBe(0);
  });

  it('counts meshes that share their amounts once, and makes speech of what a face has', () => {
    const cards = faceOf('jawOpen');
    const edge = faceOf('jawOpen');
    edge.morphTargetInfluences = cards.morphTargetInfluences;
    const rig = new FaceRig(new THREE.Group().add(cards, edge));
    for (let frame = 0; frame < 5; frame += 1) rig.move({ jawOpen: 0.2 });
    expect(amountOf(cards, 'jawOpen')).toBeCloseTo(0.2);
    rig.move({ viseme_aa: 1 });
    expect(amountOf(cards, 'jawOpen')).toBeGreaterThan(0.2);
    expect(new FaceRig(faceOf('Muscles')).found).toBe(false);
  });
});

describe('a face in play', () => {
  const still: FaceSettings = { blinks: false, eyes: 'still', speech: 1, mood: 'none', moodAmount: 1 };
  const live = (settings: Partial<FaceSettings>, seconds: number, each: (life: { amount: (name: string) => number; now: number }) => void, said = {}, loud = 0, player: { left: number; up: number } | null = null) => {
    const face = faceOf('jawOpen', 'viseme_aa', 'viseme_PP', 'browInnerUp', 'eyeBlinkLeft', 'eyeBlinkRight', 'mouthSmileLeft', 'mouthSmileRight', 'eyeLookOutLeft', 'eyeLookInLeft', 'eyeLookOutRight', 'eyeLookInRight', 'eyeLookUpLeft', 'eyeLookUpRight', 'eyeLookDownLeft');
    let seed = 3;
    const life = new FaceLife(new FaceRig(face), () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; });
    for (let now = 0; now < seconds; now += 1 / 60) {
      life.update(1 / 60, { ...still, ...settings }, said, loud, player);
      each({ amount: (name) => amountOf(face, name), now });
    }
  };

  it('blinks now and then with both eyes, wholly, and is open in between', () => {
    let [blinks, shut, open] = [0, false, 0];
    live({ blinks: true }, 60, ({ amount }) => {
      expect(amount('eyeBlinkLeft')).toBeCloseTo(amount('eyeBlinkRight'));
      if (amount('eyeBlinkLeft') > 0.95 && !shut) blinks += 1;
      shut = amount('eyeBlinkLeft') > 0.95 || (shut && amount('eyeBlinkLeft') > 0.2);
      if (amount('eyeBlinkLeft') < 0.02) open += 1;
    });
    expect(blinks).toBeGreaterThan(8);
    expect(blinks).toBeLessThan(35);
    expect(open / 3600).toBeGreaterThan(0.8);
  });

  it('looks at a player it sees, and not at one behind it', () => {
    let [left, up, frames] = [0, 0, 0];
    live({ eyes: 'player' }, 6, ({ amount, now }) => {
      if (now < 1) return;
      left += amount('eyeLookOutLeft') - amount('eyeLookInLeft');
      up += amount('eyeLookUpLeft') - amount('eyeLookDownLeft');
      frames += 1;
    }, {}, 0, { left: 20, up: 10 });
    expect(left / frames).toBeCloseTo(20 / 34, 0);
    expect(left / frames).toBeGreaterThan(0.45);
    expect(up / frames).toBeGreaterThan(0.25);
    let behind = 0;
    live({ eyes: 'player' }, 30, ({ amount }) => { behind = Math.max(behind, Math.abs(amount('eyeLookOutLeft'))); }, {}, 0, { left: 170, up: 0 });
    expect(behind).toBeLessThan(0.75);
  });

  it('says what is said, without jumping, as wide as it is told to', () => {
    let [last, step, end] = [0, 0, 0];
    live({}, 0.5, ({ amount }) => { end = amount('viseme_aa'); step = Math.max(step, Math.abs(end - last)); last = end; }, { viseme_aa: 0.8 }, 1);
    expect(end).toBeCloseTo(0.8, 1);
    expect(step).toBeLessThan(0.45);
    live({ speech: 0.5 }, 0.5, ({ amount }) => { end = amount('viseme_aa'); }, { viseme_aa: 0.8 }, 1);
    expect(end).toBeCloseTo(0.4, 1);
  });

  it('smiles less with a mouth that speaks', () => {
    let [quiet, speaking] = [0, 0];
    live({ mood: 'happy' }, 2, ({ amount }) => { quiet = amount('mouthSmileLeft'); });
    live({ mood: 'happy' }, 2, ({ amount }) => { speaking = amount('mouthSmileLeft'); }, { viseme_aa: 0.5 }, 1);
    expect(quiet).toBeCloseTo(MOODS.happy.moves.mouthSmileLeft);
    expect(speaking).toBeLessThan(quiet * 0.6);
    expect(speaking).toBeGreaterThan(0.1);
  });

  it('is set by a component whose own settings it reads back', () => {
    const defaults = Object.fromEntries(FACE_COMPONENT.props.map(({ key, default: value }) => [key, value]));
    const read = (props: Record<string, unknown>) => readFaceSettings({ id: 'f', type: 'face', enabled: true, props });
    expect(read(defaults)).toEqual(read({}));
    expect(defaults).toEqual(FACE_DEFAULTS);
    expect(read({ mood: 'peckish', eyes: 'sideways', speech: 'loud' })).toEqual(read({}));
  });
});

describe('what is said in play', () => {
  it('moves the mouth of the object that says it, until it is over or stopped', () => {
    const stop = speak('ann', (out) => { out.viseme_aa = (out.viseme_aa ?? 0) + 0.5; return 0.7; });
    const heard: Record<string, number> = {};
    expect(mouthOf('ann', heard, 0.1)).toBe(0.7);
    expect(heard).toEqual({ viseme_aa: 0.5 });
    expect(mouthOf('bob', {}, 0.1)).toBe(0);
    stop();
    expect(mouthOf('ann', {}, 0.1)).toBe(0);

    speak('ann', mouthOfText('Papa'));
    const seen = new Set<string>();
    for (let frame = 0; frame < 200; frame += 1) {
      const out: Record<string, number> = {};
      mouthOf('ann', out, 1 / 60);
      for (const [shape, amount] of Object.entries(out)) if (amount > 0.5) seen.add(shape);
    }
    expect([...seen].sort()).toEqual(['viseme_PP', 'viseme_aa']);
    const after: Record<string, number> = {};
    mouthOf('ann', after, 1 / 60);
    expect(after).toEqual({});
  });

  it('is played by the session that runs, if one does', () => {
    const stop = vi.fn();
    const play = vi.fn(() => stop);
    expect(() => say({ objectId: 'ann', text: 'Hello' })()).not.toThrow();
    const unset = setSayer(play);
    say({ objectId: 'ann', voice: 'v' })();
    expect(play).toHaveBeenCalledWith({ objectId: 'ann', voice: 'v' });
    expect(stop).toHaveBeenCalledOnce();
    unset();
    say({ objectId: 'ann', voice: 'v' });
    expect(play).toHaveBeenCalledOnce();
  });

  it('is said in a conversation by whoever the line names', () => {
    const data = normalizeDialogue({ startId: 'a', lines: [
      { id: 'a', speaker: 'Innkeeper', text: 'Welcome.', next: 'b', voice: 'welcome' },
      { id: 'b', speaker: 'You', text: 'A room, please.', next: 'c' },
      { id: 'c', speaker: 'hunter ', text: 'None left.', next: 'd', voice: '  ' },
      { id: 'd', speaker: '', text: 'He shrugs.', next: null },
    ] });
    expect(data.lines[0].voice).toBe('welcome');
    expect(data.lines[2]).not.toHaveProperty('voice');
    const objects = [{ id: 'npc', name: 'Man behind the bar' }, { id: 'h', name: 'Hunter' }];
    const by = (line: number) => lineSpeaker({ objectId: 'npc', data, line: data.lines[line] }, objects);
    expect([0, 1, 2, 3].map(by)).toEqual(['npc', null, 'h', 'npc']);
  });
});

describe('a copied character', () => {
  const hairy = (): THREE.Group => {
    const hair = faceOf('jawOpen');
    hair.material = new THREE.MeshStandardMaterial({ map: new THREE.Texture(), transparent: true });
    const teeth = faceOf('jawOpen');
    teeth.userData[OWN_SHADE_KEY] = true;
    const model = new THREE.Group().add(hair, teeth);
    splitAlphaCards(model);
    return model;
  };

  it('has the soft edge of its hair move with the hair', () => {
    const [hair] = cloneCharacterModel(hairy()).children as THREE.Mesh[];
    const edge = hair.children.find((child) => child.userData[CARD_FRINGE_KEY]) as THREE.Mesh;
    expect(edge.morphTargetInfluences).toBe(hair.morphTargetInfluences);
  });

  it('casts no shadow by that edge, and takes none on what has its shade already', () => {
    const model = cloneCharacterModel(hairy());
    setModelShadows(model, true, true);
    const [hair, teeth] = model.children as THREE.Mesh[];
    expect([hair.castShadow, hair.receiveShadow, hair.children[0].castShadow]).toEqual([true, true, false]);
    expect([teeth.castShadow, teeth.receiveShadow]).toEqual([true, false]);
    setModelShadows(model, false, false);
    expect(hair.castShadow || hair.receiveShadow).toBe(false);
  });
});
