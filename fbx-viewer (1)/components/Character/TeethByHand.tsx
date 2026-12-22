import React, { useEffect } from 'react';
import type { CharacterFigure } from '../../utils/character/figure';
import type { ToothId } from '../../utils/character/teeth';
import { usePointerPick, type PointerPick } from './usePointerPick';

export interface TeethByHandProps extends Omit<PointerPick<ToothId>, 'find'> {
  figure: CharacterFigure;
  /** The tooth to light up, pointed at here or anywhere else. */
  over: ToothId | null;
}

/** Lets the pointer pick the character's teeth. */
export const TeethByHand: React.FC<TeethByHandProps> = ({ figure, over, ...pick }) => {
  useEffect(() => {
    figure.glowTooth(over);
    return () => figure.glowTooth(null);
  }, [figure, over]);
  usePointerPick({ ...pick, find: (ray) => figure.toothAt(ray) });
  return null;
};
