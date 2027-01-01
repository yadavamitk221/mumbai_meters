import type { GameModule } from '../core/types';

/** Load order matters: lighting first, then the ground, then things that stand on it, then things that move. */
export const MODULE_ORDER = ['environment', 'roads', 'buildings', 'landmarks', 'backdrop', 'nature', 'vehicles', 'people', 'game'] as const;

export const MODULE_LOADERS: Record<string, () => Promise<{ default: () => GameModule }>> = {
  environment: () => import('./environment/index'),
  roads: () => import('./roads/index'),
  buildings: () => import('./buildings/index'),
  landmarks: () => import('./landmarks/index'),
  backdrop: () => import('./backdrop/index'),
  nature: () => import('./nature/index'),
  vehicles: () => import('./vehicles/index'),
  people: () => import('./people/index'),
  game: () => import('./game/index'),
};
