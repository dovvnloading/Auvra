import * as THREE from 'three';
import { setShaderStage, type ShaderStage } from './shaderStages';

/**
 * SKIN AND HAIR
 *
 * Two kinds of surface that light does not simply bounce off:
 *   skin  light soaks in a little way and comes out beside where it went in, red furthest. So it goes into shadow
 *         gradually and reddest last, red hardly sees the pores, and creases darken toward red rather than grey;
 *   hair  is drawn as sheets of strands, and light passes between and through strands. So a sheet's inside takes the
 *         light its outside does, hair facing away from a light is not black, and a light behind it shows through. A
 *         second, softer highlight in the hair's own colour lies beside the first.
 *
 * A material says which it is in `userData`, which its clones and a glTF file (as the material's extras) carry along.
 * The WebGL renderer draws it with the shader stage below; the WebGPU one has the same sums in
 * renderer/gpu/shadingWgsl.ts, with the numbers from here.
 */

export type ShadingModel = 'skin' | 'hair';

/** Where a material says which it is, and the name of it in a glTF material's extras. */
export const SHADING_KEY = 'auvraShading';

export const SKIN_LIGHT = {
    /** How far past facing away skin still takes light, by colour. */
    spread: [0.34, 0.13, 0.07],
    /** How far each colour goes by the skin's shape rather than by its pores and lines. */
    smooth: [0.75, 0.4, 0.2],
    /** What occlusion is raised to, by colour. */
    crease: [0.75, 0.92, 1],
    /** Occlusion below which no light reaches skin at all, and above which all of it does: few lights cast shadows as fine as the edge of an eyelid. */
    pocket: [0.2, 0.6],
} as const;

export const HAIR_LIGHT = {
    /** How far past facing away hair still takes light. */
    spread: 0.45,
    /** How much of a light straight behind the hair comes through. */
    through: 0.5,
    throughPower: 5,
    /** The second highlight: how strong, how narrow, and how far along the strands it lies. */
    glow: 0.35,
    glowPower: 18,
    glowShift: 0.22,
    /** How far the inside of a sheet turns to the eye; the rest of it faces where the outside does. */
    insideTurn: 0.45,
} as const;

const number = (value: number): string => (Number.isInteger(value) ? value.toFixed(1) : String(value));
const three = (values: readonly number[]): string => `vec3( ${values.map(number).join(', ')} )`;

const SKIN_FUNCTIONS = /* glsl */ `
vec3 auvraSkinShape;
float auvraSkinReached = 1.0;

void RE_Direct_Skin( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	vec3 before = reflectedLight.directDiffuse;
	RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	const vec3 spread = ${three(SKIN_LIGHT.spread)};
	vec3 facing = mix( vec3( dot( geometryNormal, directLight.direction ) ), vec3( dot( auvraSkinShape, directLight.direction ) ), ${three(SKIN_LIGHT.smooth)} );
	vec3 taken = pow( saturate( ( facing + spread ) / ( 1.0 + spread ) ), 1.0 + spread );
	reflectedLight.directDiffuse = before + taken * directLight.color * BRDF_Lambert( material.diffuseColor );
}

void RE_Direct_SkinReached( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	IncidentLight reached = directLight;
	reached.color *= auvraSkinReached;
	RE_Direct_Skin( reached, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
}

#undef RE_Direct
#define RE_Direct RE_Direct_SkinReached
`;

const SKIN_POCKETS = /* glsl */ `
#ifdef USE_AOMAP
	auvraSkinReached = smoothstep( ${number(SKIN_LIGHT.pocket[0])}, ${number(SKIN_LIGHT.pocket[1])}, texture2D( aoMap, vAoMapUv ).r );
#endif
`;

const SKIN_CREASES = /* glsl */ `
#ifdef USE_AOMAP
	reflectedLight.indirectDiffuse *= pow( vec3( max( ambientOcclusion, 0.02 ) ), ${three(SKIN_LIGHT.crease)} - 1.0 );
#endif
`;

const HAIR_FUNCTIONS = /* glsl */ `
void RE_Direct_Hair( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	vec3 before = reflectedLight.directDiffuse;
	RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	const float spread = ${number(HAIR_LIGHT.spread)};
	float taken = pow( saturate( ( dot( geometryNormal, directLight.direction ) + spread ) / ( 1.0 + spread ) ), 1.0 + spread );
	float through = ${number(HAIR_LIGHT.through)} * pow( saturate( - dot( geometryViewDir, directLight.direction ) ), ${number(HAIR_LIGHT.throughPower)} );
	reflectedLight.directDiffuse = before + ( taken + through ) * directLight.color * BRDF_Lambert( material.diffuseColor );
	#ifdef USE_ANISOTROPY
		vec3 strand = material.anisotropyB;
		if ( dot( strand, ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ) < 0.0 ) strand = - strand;
		float along = dot( normalize( strand - geometryNormal * ${number(HAIR_LIGHT.glowShift)} ), normalize( directLight.direction + geometryViewDir ) );
		float glow = pow( max( 1.0 - along * along, 0.0 ), ${number(HAIR_LIGHT.glowPower / 2)} );
		reflectedLight.directSpecular += ${number(HAIR_LIGHT.glow)} * glow * taken * directLight.color * material.diffuseColor;
	#endif
}

#undef RE_Direct
#define RE_Direct RE_Direct_Hair
`;

/** The inside of a sheet of hair is turned from facing the eye to where the outside faces, as far as an eye can see that. */
const HAIR_INSIDES = /* glsl */ `
	if ( ! gl_FrontFacing ) {
		vec3 hairToEye = normalize( vViewPosition );
		normal = normalize( hairToEye * ( ${number(HAIR_LIGHT.insideTurn)} + dot( normal, hairToEye ) ) - normal );
	}
`;

const PHYSICAL_LIGHTS = '#include <lights_physical_pars_fragment>';
const AFTER_NORMAL = '#include <clearcoat_normal_fragment_begin>';
const OCCLUSION = '#include <aomap_fragment>';

const STAGES: Record<ShadingModel, ShaderStage> = {
    skin: {
        patch: (shader) => {
            shader.fragmentShader = shader.fragmentShader
                .replace(PHYSICAL_LIGHTS, `${PHYSICAL_LIGHTS}\n${SKIN_FUNCTIONS}`)
                .replace(AFTER_NORMAL, `auvraSkinShape = nonPerturbedNormal;\n${SKIN_POCKETS}\n${AFTER_NORMAL}`)
                .replace(OCCLUSION, `${OCCLUSION}\n${SKIN_CREASES}`);
        },
        key: () => 'shading-skin-2',
    },
    hair: {
        patch: (shader) => {
            shader.fragmentShader = shader.fragmentShader
                .replace(PHYSICAL_LIGHTS, `${PHYSICAL_LIGHTS}\n${HAIR_FUNCTIONS}`)
                .replace(AFTER_NORMAL, `${HAIR_INSIDES}\n${AFTER_NORMAL}`);
        },
        key: () => 'shading-hair-1',
    },
};

/** What a material says it is: null for everything that is neither skin nor hair, and for a word this does not know. */
export const shadingModelOf = (material: THREE.Material): ShadingModel | null => {
    const said: unknown = material.userData[SHADING_KEY];
    return said === 'skin' || said === 'hair' ? said : null;
};

const drawn = new WeakMap<THREE.Material, ShadingModel>();

const draw = (material: THREE.Material, model: ShadingModel): void => {
    if (drawn.get(material) === model) return;
    const clonesKeepIt = drawn.has(material);
    drawn.set(material, model);
    setShaderStage(material, 'shading', STAGES[model]);
    if (clonesKeepIt) return;
    // three copies `userData` to a clone, but not what patches its shader.
    const plainClone = material.clone.bind(material);
    material.clone = () => {
        const copy = plainClone();
        const said = shadingModelOf(copy);
        if (said) draw(copy, said);
        return copy;
    };
};

/** Has a material lit as skin or hair, itself and every clone of it. */
export const setShadingModel = (material: THREE.Material, model: ShadingModel): void => {
    material.userData[SHADING_KEY] = model;
    draw(material, model);
};

/** Lights the materials of a loaded model as they say they are. */
export const restoreShadingModels = (root: THREE.Object3D): void => {
    root.traverse((node) => {
        const { material } = node as THREE.Mesh;
        if (!material) return;
        for (const one of Array.isArray(material) ? material : [material]) {
            const model = shadingModelOf(one);
            if (model && (one as THREE.MeshStandardMaterial).isMeshStandardMaterial) draw(one, model);
        }
    });
};
