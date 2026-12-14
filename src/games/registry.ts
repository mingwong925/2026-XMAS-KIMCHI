import type { MiniGameDefinition, MiniGameId } from "./types";
import { canDashMiniGame } from "./racing";
import { petKimchiMiniGame } from "./pet-kimchi";

/**
 * Ordered registry of the Hub's Mini-Games: `Can Dash` (`1`) and `Pet Kimchi` (`2`).
 */
export class MiniGameRegistry {
  private readonly games = new Map<MiniGameId, MiniGameDefinition>();

  constructor(definitions: readonly MiniGameDefinition[] = []) {
    for (const definition of definitions) this.register(definition);
  }

  register(definition: MiniGameDefinition): void {
    if (this.games.has(definition.id)) {
      throw new Error(`Duplicate Mini-Game id: ${definition.id}`);
    }
    this.games.set(definition.id, definition);
  }

  get(id: MiniGameId): MiniGameDefinition | undefined {
    return this.games.get(id);
  }

  has(id: MiniGameId): boolean {
    return this.games.has(id);
  }

  /** Insertion order: the Host Dock's 1 / 2 keys follow it. */
  list(): readonly MiniGameDefinition[] {
    return [...this.games.values()];
  }
}

/** The shipped v2 registry: Can Dash (`1`) and Pet Kimchi (`2`). */
export function createMiniGameRegistry(): MiniGameRegistry {
  return new MiniGameRegistry([canDashMiniGame, petKimchiMiniGame]);
}
