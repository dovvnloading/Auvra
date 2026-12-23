import { useEffect, useState } from 'react';
import type { LoadedModelData } from '../../types';
import { buildCharacterModel } from '../../utils/character/characterGlb';
import type { CharacterKit } from '../../utils/character/kit';
import { textureUrl } from '../../utils/character/loadKit';
import { sameBuild, type ModelBuild, type ModelFacts } from '../../utils/character/modelBuild';
import type { CharacterRecipe } from '../../utils/character/recipe';
import { loadModelFile } from '../../utils/modelLoader';
import { disposeModel } from '../../utils/processing/ModelLifecycle';
import { setModelShadows } from '../../utils/processing/ModelMaterials';

/** A character's model as it will be saved, made to be looked at first. */
export interface MadeModel {
  recipe: CharacterRecipe;
  build: ModelBuild;
  glb: ArrayBuffer;
  facts: ModelFacts;
  /** The file as this engine reads it. */
  model: LoadedModelData;
}

/** Choices made one soon after another are one model to make. */
const SETTLES = 250;

/** Makes the model of a character while it is `wanted`, again for every change; the one before stays until the next is there. */
export const useMadeModel = (kit: CharacterKit | null, recipe: CharacterRecipe, build: ModelBuild, wanted: boolean): { made: MadeModel | null; making: boolean; problem: string | null } => {
  const [made, setMade] = useState<MadeModel | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const current = made !== null && made.recipe === recipe && sameBuild(made.build, build);

  useEffect(() => {
    if (!wanted) setMade(null);
    if (!wanted || !kit || current) return undefined;
    let live = true;
    setProblem(null);
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const { glb, facts } = await buildCharacterModel(kit, recipe, { urlOf: textureUrl, build });
          if (!live) return;
          const loaded = await loadModelFile(new File([glb], 'character.glb', { type: 'model/gltf-binary' }), { normalize: false, compressTextures: false });
          if (!live) {
            disposeModel(loaded);
            return;
          }
          setModelShadows(loaded.object, true, true);
          setMade({ recipe, build, glb, facts, model: loaded });
        } catch (error) {
          if (live) setProblem(error instanceof Error ? error.message : 'The model could not be made.');
        }
      })();
    }, SETTLES);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [kit, recipe, build, wanted, current]);

  // Freed once the stage has let go of it.
  useEffect(() => (made ? () => {
    setTimeout(() => disposeModel(made.model), 0);
  } : undefined), [made]);

  return { made: wanted ? made : null, making: wanted && !current && !problem, problem };
};
