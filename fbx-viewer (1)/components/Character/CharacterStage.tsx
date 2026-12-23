import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Grid, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { AuvraCanvas } from '../../renderer/AuvraCanvas';
import { isGpuRenderer } from '../../renderer/gpu/frame';
import { captureLightPanels, type LightPanel } from '../Scene/localEnvironmentCapture';
import { StageLight, type StageLighting } from '../Tools/Retexture/RetextureStage';
import type { CharacterFigure } from '../../utils/character/figure';
import type { KitSlider } from '../../utils/character/kit';
import { spotOf, type PiercingId } from '../../utils/character/piercings';
import type { Vector } from '../../utils/character/vectors';
import { TEETH } from '../../utils/character/teeth';
import { MadeOnStage } from './MadeOnStage';
import { PhotoEye, type PhotoEyeProps } from './PhotoEye';
import { MarksByHand, MarksOverlay, type MarksByHandProps } from './MarksByHand';
import { PiercingsByHand, type PiercingsByHandProps } from './PiercingsByHand';
import { SculptByHand, type SculptByHandProps } from './SculptByHand';
import { ShapeByHand, type ShapeByHandProps } from './ShapeByHand';
import { StageActor, type Role } from './StageActor';
import { TeethByHand, type TeethByHandProps } from './TeethByHand';
import type { MadeModel } from './useMadeModel';

/** `close` is on the place that is being pierced, or on a mark on the skin. */
export type CharacterView = 'body' | 'face' | 'mouth' | 'close';

/** What the close view is on: a place to pierce, or one on the skin and how much round it to see, in metres. */
export type CloseUp = PiercingId | { place: Vector; span: number };
const closeFrame = (figure: CharacterFigure, on: CloseUp) => (typeof on === 'string' ? figure.piercingFrame(on) : figure.placeFrame(on.place, on.span));

/** What a close-up shows. One view shows several places to pierce: going from one to another there leaves it be. */
const shownIn = (on: CloseUp): string => {
  if (typeof on !== 'string') return `skin ${on.place.join()} ${on.span}`;
  const { site: { region }, side } = spotOf(on)!;
  if (region === 'ear') return `ear ${side}`;
  return ['nose', 'brow', 'mouth'].includes(region) ? 'face' : region;
};

/** Where each view looks from: the body from a little to the side and above, the face and the mouth nearly straight on. */
const VIEW_FROM: Record<Exclude<CharacterView, 'close'>, THREE.Vector3> = {
  body: new THREE.Vector3(0.38, 0.16, 1).normalize(),
  face: new THREE.Vector3(0.32, 0.05, 1).normalize(),
  mouth: new THREE.Vector3(0.1, 0.02, 1).normalize(),
};

/** The mouth view is this many times as wide as the front teeth. */
const MOUTH_ROOM = 1.45;

/** How near the camera may come, and from how far below it may look: teeth are seen from closer, and from under the upper row. */
const NEAREST = { body: 0.15, face: 0.15, mouth: 0.05, close: 0.04 } as const;
const LOWEST = { body: Math.PI / 2.02, face: Math.PI / 2.02, mouth: Math.PI * 0.72, close: Math.PI * 0.72 } as const;

/** The face view looks this far below the middle of the head, as a share of its size: the neck and shoulders weigh less than hair. */
const FACE_BELOW = 0.12;
/** The room a view of the face leaves over the head, against the size of the head; and what more grown there, in metres, frames it anew. */
const [HAIR_ABOVE, GROWN_ANEW] = [0.25, 0.01];

/** The floor and lights are sized for this: a tall person with room around them. */
const STAGE_UNIT = 2;

interface Rig {
  environment: number;
  ambient: number;
  /** Those that are `shadowed` are kept off what lies behind something else: the strongest from before, and that from behind, which would shine through heads into ears and noses. */
  lights: { from: [number, number, number]; intensity: number; color: string; shadowed?: boolean }[];
  /** What the character's eyes and skin reflect, and the light that gives them from all round. */
  panels: LightPanel[];
  surround: string;
}

/** Lit as a portrait is: a large soft light up and to one side, a weaker one opposite, and light from behind to pick out hair and shoulders. */
const PORTRAIT: Record<StageLighting, Rig> = {
  studio: {
    environment: 0.9,
    ambient: 0,
    lights: [
      { from: [3.4, 4.6, 5], intensity: 2.1, color: '#fff1e2', shadowed: true },
      { from: [-5, 2, 3.5], intensity: 0.45, color: '#dbe6ff' },
      { from: [-3.6, 4.2, -5], intensity: 2.2, color: '#eaf1ff', shadowed: true },
      { from: [4.5, 3, -4.5], intensity: 1.1, color: '#ffe9d2' },
    ],
    panels: [
      { color: '#fff3e4', intensity: 5.5, position: [3.4, 3.8, 5], scale: [2.6, 3.4] },
      { color: '#cfe0ff', intensity: 1.3, position: [-5, 1.6, 3.4], scale: [3, 4.4] },
      { color: '#ffffff', intensity: 1.5, position: [0, 7, 0], scale: [6, 6] },
      { color: '#e6eeff', intensity: 2, position: [-3.6, 3, -5], scale: [1.6, 5] },
    ],
    surround: '#2c2e33',
  },
  daylight: {
    environment: 1.1,
    ambient: 0,
    lights: [{ from: [6, 8, 4.5], intensity: 3, color: '#fff3e0', shadowed: true }],
    panels: [
      { color: '#bcd7ff', intensity: 1.5, position: [0, 7, 0], scale: [22, 22] },
      { color: '#fff1da', intensity: 9, position: [6, 7, 4.5], scale: [1.6, 1.6] },
      { color: '#b7a88f', intensity: 0.5, position: [0, -5, 0], scale: [22, 22] },
    ],
    surround: '#8296ad',
  },
  // For judging colour alone: no light picks out one side.
  flat: { environment: 1, ambient: 0, lights: [], panels: [], surround: '#d9d9d9' },
};

/** Sharp enough that a window of light in an eye keeps its corners. */
const REFLECTION_SIZE = 256;

/** The rig's panels as the light and reflections around the character. */
const PortraitSurround: React.FC<{ lighting: StageLighting }> = ({ lighting }) => {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const invalidate = useThree((state) => state.invalidate);
  useLayoutEffect(() => {
    // The capture is a WebGL cube; a WebGPU view has its own.
    if (isGpuRenderer(gl)) return undefined;
    const { panels, surround, environment } = PORTRAIT[lighting];
    const target = captureLightPanels(gl, panels, { size: REFLECTION_SIZE, surround });
    const before = { map: scene.environment, intensity: scene.environmentIntensity };
    scene.environment = target.texture;
    scene.environmentIntensity = environment;
    invalidate();
    return () => {
      scene.environment = before.map;
      scene.environmentIntensity = before.intensity;
      target.dispose();
    };
  }, [gl, invalidate, lighting, scene]);
  return null;
};

interface CameraGoal { target: THREE.Vector3; position: THREE.Vector3 }

/** The point a view keeps in sight: the middle of the head, of the body, between the rows of teeth, or of what is about the place `at`. */
const focusOf = (figure: CharacterFigure, view: CharacterView, at: CloseUp): THREE.Vector3 => {
  if (view === 'close') return closeFrame(figure, at).middle;
  const { head, box } = figure.frame();
  if (view === 'mouth') return figure.mouthFrame()?.middle ?? head;
  return view === 'face' ? head : box.getCenter(new THREE.Vector3());
};

/** The camera place and the point it looks at that frame `view` of the character. */
const goalFor = (figure: CharacterFigure, view: CharacterView, at: CloseUp, fov: number, aspect: number): CameraGoal => {
  const { head, headSize, box } = figure.frame();
  const halfTan = Math.tan(THREE.MathUtils.degToRad(fov) / 2);
  if (view === 'close') {
    const { middle, way, span } = closeFrame(figure, at);
    return { target: middle, position: middle.clone().addScaledVector(way, span / 2 / halfTan / Math.min(1, aspect)) };
  }
  const mouth = view === 'mouth' ? figure.mouthFrame() : null;
  if (mouth) {
    const way = VIEW_FROM.mouth.clone().applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), mouth.facing));
    const distance = (mouth.width * MOUTH_ROOM) / 2 / halfTan / Math.min(1, aspect);
    return { target: mouth.middle, position: mouth.middle.clone().addScaledVector(way, distance) };
  }
  const over = figure.grownOver();
  if (view !== 'body') {
    // The head with its hair and what else grows on it, and the neck below it.
    const room = Math.max(0, over - headSize * HAIR_ABOVE);
    const span = Math.max(headSize, 0.05) * 2.7 + room;
    const distance = span / 2 / halfTan / Math.min(1, aspect);
    const target = head.clone();
    target.y += room / 2 - headSize * FACE_BELOW;
    return { target, position: target.clone().addScaledVector(VIEW_FROM.face, distance) };
  }
  box.max.y += over;
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  const depth = Math.max(size.x, size.z);
  const distance = Math.max(size.y * 1.1 / 2 / halfTan, depth * 1.1 / 2 / halfTan / aspect) + depth / 2;
  return { target: centre, position: centre.clone().addScaledVector(VIEW_FROM.body, distance) };
};

/** Copies one texture over part of another. The renderer takes these in another order from r165 on, and its types already do. */
const copyInto = (gl: THREE.WebGLRenderer, piece: THREE.Texture, texture: THREE.Texture, at: THREE.Vector2): void => {
  if (Number.parseInt(THREE.REVISION, 10) >= 165) gl.copyTextureToTexture(piece, texture, null, at);
  else (gl.copyTextureToTexture as unknown as (at: THREE.Vector2, piece: THREE.Texture, texture: THREE.Texture) => void)(at, piece, texture);
};

type Controls = THREE.EventDispatcher<{ start: object }> & { target: THREE.Vector3; update: () => void };

/**
 * Moves the camera to frame the view asked for, on a new view and whenever `frameSignal` changes, and
 * keeps what it looks at in sight as the character changes shape, at the angle and distance it was left.
 */
const CameraRig: React.FC<{ figure: CharacterFigure; view: CharacterView; closeTo: CloseUp; frameSignal: number; holding: React.MutableRefObject<boolean>; stays: boolean }> = ({ figure, view, closeTo, frameSignal, holding, stays }) => {
  const camera = useThree((state) => state.camera) as THREE.PerspectiveCamera;
  const controls = useThree((state) => state.controls) as unknown as Controls | null;
  const invalidate = useThree((state) => state.invalidate);
  const aspect = useThree((state) => state.viewport.aspect);
  const aspectNow = useRef(aspect);
  aspectNow.current = aspect;
  const goal = useRef<CameraGoal | null>(null);
  const focus = useRef<THREE.Vector3 | null>(null);
  const seen = useRef(-1);
  const viewNow = useRef(view);
  viewNow.current = view;
  const closeNow = useRef(closeTo);
  closeNow.current = closeTo;
  const shows = view === 'close' ? shownIn(closeTo) : view;
  const framedOnce = useRef(false);
  /** How far horns and ears stood over the head as it was framed; null once the view was turned by hand. */
  const framedOver = useRef<number | null>(null);
  /** How wide the stage was for its height when it was framed. */
  const framedWide = useRef(aspect);

  useEffect(() => {
    if (!controls) return;
    goal.current = goalFor(figure, viewNow.current, closeNow.current, camera.fov, aspectNow.current);
    framedOver.current = figure.grownOver();
    framedWide.current = aspectNow.current;
    focus.current = goal.current.target.clone();
    seen.current = figure.revision;
    // The first framing is a cut, not a move from wherever the camera began.
    if (!framedOnce.current) {
      framedOnce.current = true;
      controls.target.copy(goal.current.target);
      camera.position.copy(goal.current.position);
      goal.current = null;
      controls.update();
    }
    invalidate();
  }, [camera, controls, figure, frameSignal, invalidate, shows]);

  // Taking hold of the view stops a move under way.
  useEffect(() => {
    if (!controls) return undefined;
    const stop = () => { goal.current = null; framedOver.current = null; };
    controls.addEventListener('start', stop);
    return () => controls.removeEventListener('start', stop);
  }, [controls]);

  useFrame((_, delta) => {
    if (!controls || !framedOnce.current) return;
    if (figure.revision !== seen.current) {
      seen.current = figure.revision;
      const next = focusOf(figure, viewNow.current, closeNow.current);
      // While a part of the body is held the view stays put, or what is held would slip from under the pointer; and between strokes of a brush too (`stays`).
      if (focus.current && !holding.current && !stays) {
        const shift = next.clone().sub(focus.current);
        if (goal.current) {
          goal.current.target.add(shift);
          goal.current.position.add(shift);
        } else {
          controls.target.add(shift);
          camera.position.add(shift);
          controls.update();
        }
      }
      focus.current = next;
      // Horns that have just been chosen are to be seen, unless the view is the user's own by now.
      const over = figure.grownOver();
      if (framedOver.current !== null && !stays && (viewNow.current === 'face' || viewNow.current === 'body') && Math.abs(over - framedOver.current) > GROWN_ANEW) {
        framedOver.current = over;
        goal.current = goalFor(figure, viewNow.current, closeNow.current, camera.fov, aspectNow.current);
      }
    }
    // A stage made wider or narrower shows as much of the character as before, again only while the view is as it was framed.
    if (framedOver.current !== null && !stays && Math.abs(aspectNow.current - framedWide.current) > 0.02) {
      framedWide.current = aspectNow.current;
      goal.current = goalFor(figure, viewNow.current, closeNow.current, camera.fov, aspectNow.current);
    }
    const wanted = goal.current;
    if (!wanted) return;
    // The stage draws on demand, so the first frame of a move can come long after the one before: no jump.
    const step = 1 - Math.exp(-Math.min(delta, 1 / 30) * 9);
    controls.target.lerp(wanted.target, step);
    camera.position.lerp(wanted.position, step);
    if (camera.position.distanceToSquared(wanted.position) < 1e-8 && controls.target.distanceToSquared(wanted.target) < 1e-8) goal.current = null;
    else invalidate();
    controls.update();
  });
  return null;
};

/**
 * The stage draws only when something changes, not every frame: the character says when it has changed
 * (a new shape, a picture arrived), and so does each stage setting.
 */
const DrawOnChange: React.FC<{ figure: CharacterFigure; lighting: StageLighting; floor: boolean; turntable: boolean }> = ({ figure, lighting, floor, turntable }) => {
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    figure.onChange = () => invalidate();
    invalidate();
    return () => { figure.onChange = () => undefined; };
  }, [figure, invalidate]);
  useEffect(() => {
    // Skin that is painted on is written to the card where it changed, not all of it again.
    figure.setPatcher((texture, picture, x, y) => {
      if (isGpuRenderer(gl)) return gl.textures.patch(texture, picture, x, y);
      const piece = new THREE.Texture(picture);
      copyInto(gl, piece, texture, new THREE.Vector2(x, y));
      piece.dispose();
      return true;
    });
    return () => figure.setPatcher(null);
  }, [figure, gl]);
  // The environment light's strength is set outside React's own updates, so a new lighting asks for a picture itself.
  useEffect(() => { invalidate(); }, [invalidate, lighting, floor, turntable]);
  // The turntable eases in from a standstill, too little at first to count as the view changing, so while it is on every frame asks for the next.
  useFrame(() => { if (turntable) invalidate(); });
  return null;
};

export interface CharacterStageProps {
  figure: CharacterFigure;
  view: CharacterView;
  lighting: StageLighting;
  floor: boolean;
  turntable: boolean;
  frameSignal: number;
  role: Role;
  /** Shaping by hand, while it is on. */
  hand: Omit<ShapeByHandProps, 'figure' | 'holding' | 'onHand'> | null;
  /** Picking teeth, while that is what the pointer does. */
  teeth: Omit<TeethByHandProps, 'figure' | 'onAt'> | null;
  /** Picking places to pierce, while that is what the pointer does. */
  piercings: Omit<PiercingsByHandProps, 'figure' | 'onAt'> | null;
  /** Painting on the skin and putting designs on it, while that is what the pointer does. */
  marks: Omit<MarksByHandProps, 'figure' | 'onAt' | 'overlay'> | null;
  /** Sculpting, while that is what the pointer does. */
  sculpt: Omit<SculptByHandProps, 'figure' | 'holding' | 'overlay'> | null;
  /** The place the close view is on. */
  closeTo: CloseUp;
  /** Seeing it as the camera saw someone on a photo it is matched to; `beside` that photo or behind it. */
  photo: (Omit<PhotoEyeProps, 'figure' | 'camera' | 'place'> & { camera: PhotoEyeProps['camera'] | null; place: PhotoEyeProps['place'] | null; beside: boolean }) | null;
  /** The model as it will be saved, to look at in the character's place, and whether its triangles are drawn on it. */
  made: { model: MadeModel; lines: boolean } | null;
  /** The name of the part of the body a slider shapes. */
  partName: (slider: KitSlider) => string;
}

/** The character on a lit stage with a floor. */
export const CharacterStage: React.FC<CharacterStageProps> = ({ figure, view, lighting, floor, turntable, frameSignal, role, hand, teeth, piercings, marks, sculpt, closeTo, photo, made, partName }) => {
  const rig = PORTRAIT[lighting];
  // A brush is worked with from as near as need be.
  const near = marks || sculpt ? 'close' : view;
  const holding = useRef(false);
  const label = useRef<HTMLDivElement>(null);
  const overlay = useRef<SVGSVGElement>(null);
  const lines = useRef<THREE.Mesh>(null);
  // Follows the pointer, so it is moved without drawing the stage's React tree again.
  const nameBeside = (at: { name: string; x: number; y: number } | null) => {
    if (!label.current) return;
    label.current.style.opacity = at ? '1' : '0';
    if (!at) return;
    label.current.textContent = at.name;
    label.current.style.transform = `translate(${Math.round(at.x + 16)}px, ${Math.round(at.y + 14)}px)`;
  };
  return (
    <div className={`absolute inset-y-0 right-0 ${photo?.beside ? 'left-1/2' : 'left-0'} bg-[radial-gradient(ellipse_at_50%_62%,#6d6f74_0%,#505257_42%,#2b2c30_100%)]`}>
      <AuvraCanvas surfaceId="preview-character-creator" role="preview" frameloop="demand" shadows="soft" camera={{ position: [0.8, 1.3, 4], fov: 30, near: 0.01, far: 200 }} className="absolute inset-0">
        <PortraitSurround lighting={lighting} />
        {rig.ambient > 0 && <ambientLight intensity={rig.ambient} />}
        {rig.lights.map((light) => <StageLight key={light.from.join()} from={light.from} intensity={light.intensity} color={light.color} unit={STAGE_UNIT} casts={floor && Boolean(light.shadowed)} />)}

        <group visible={!made}><primitive object={figure.root} /></group>
        {made && <MadeOnStage made={made.model} lines={made.lines} />}

        {floor && (
          <>
            <Grid
              ref={lines}
              args={[STAGE_UNIT * 24, STAGE_UNIT * 24]}
              cellSize={STAGE_UNIT / 12}
              cellThickness={0.6}
              cellColor="#5d5f64"
              sectionSize={STAGE_UNIT / 3}
              sectionThickness={0.9}
              sectionColor="#74767c"
              fadeDistance={STAGE_UNIT * 6}
              fadeStrength={1.8}
              side={THREE.DoubleSide}
            />
            <mesh rotation-x={-Math.PI / 2} position-y={0.002} receiveShadow>
              <planeGeometry args={[STAGE_UNIT * 12, STAGE_UNIT * 12]} />
              <shadowMaterial transparent opacity={0.42} />
            </mesh>
          </>
        )}

        <OrbitControls makeDefault enableDamping autoRotate={turntable} autoRotateSpeed={1.1} zoomToCursor={marks !== null || sculpt !== null} minDistance={NEAREST[near]} maxDistance={40} minPolarAngle={0} maxPolarAngle={LOWEST[near]} />
        {photo?.camera && photo.place
          ? <PhotoEye figure={figure} camera={photo.camera} place={photo.place} linked={photo.linked} onFree={photo.onFree} />
          : <CameraRig figure={figure} view={view} closeTo={closeTo} frameSignal={frameSignal} holding={holding} stays={sculpt !== null} />}
        <DrawOnChange figure={figure} lighting={lighting} floor={floor} turntable={turntable} />
        <StageActor figure={figure} holding={holding} floor={lines} lines={STAGE_UNIT / 3} {...role} />
        {hand && <ShapeByHand {...hand} figure={figure} holding={holding} onHand={(at) => nameBeside(at && { ...at, name: partName(at.slider) })} />}
        {teeth && <TeethByHand {...teeth} figure={figure} onAt={(at) => nameBeside(at && { ...at, name: TEETH.find(({ id }) => id === at.id)!.label })} />}
        {piercings && <PiercingsByHand {...piercings} figure={figure} onAt={(at) => nameBeside(at && { ...at, name: spotOf(at.id)!.label })} />}
        {marks && <MarksByHand {...marks} figure={figure} onAt={nameBeside} overlay={overlay} />}
        {sculpt && <SculptByHand {...sculpt} figure={figure} holding={holding} overlay={overlay} />}
      </AuvraCanvas>
      <MarksOverlay ref={overlay} />
      <div ref={label} aria-hidden style={{ opacity: 0 }} className="pointer-events-none absolute left-0 top-0 whitespace-nowrap rounded bg-ground/90 px-1.5 py-0.5 text-2xs text-ink" />
    </div>
  );
};
