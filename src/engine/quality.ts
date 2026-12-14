/**
 * Phase 19 D7: Render quality tiers.
 *
 * Tiers adjust render settings only (DPR cap, MSAA, directional shadow-map
 * resolution) and never add, remove, or re-batch scene content.
 */
export type QualityTier = "high" | "low";

export interface QualitySettings {
  readonly tier: QualityTier;
  readonly maxPixelRatio: number;
  readonly antialias: boolean;
  /** Directional shadow-map edge, in texels. */
  readonly shadowMapSize: number;
}

export interface QualityInput {
  readonly search: string;
  readonly devicePixelRatio: number;
  readonly coarsePointer: boolean;
  /** `navigator.deviceMemory`, optional in Safari and non-supporting browsers. */
  readonly deviceMemory?: number;
  /** Persisted user preference from localStorage (beats device hints, yields to `?quality=`). */
  readonly stored?: string | null;
}

export const QUALITY_STORAGE_KEY = "office.quality";

const HIGH_DPR_CAP = 2;
const LOW_DPR_CAP = 1.5;
const HIGH_SHADOW_MAP_SIZE = 4096;
const LOW_SHADOW_MAP_SIZE = 1024;
const LOW_MEMORY_GB_THRESHOLD = 4;

/**
 * Resolve the render tier once at boot (Phase 19 D7).
 *
 * Precedence:
 * 1. Explicit `?quality=high|low` query override (invalid values are ignored).
 * 2. Stored user choice from `localStorage` (`QUALITY_STORAGE_KEY`).
 * 3. Device hints: coarse pointer or `deviceMemory <= 4` GB selects `"low"`.
 * 4. Default `"high"` (keeps desktop defaults unchanged).
 */
export function resolveQuality(input: QualityInput): QualitySettings {
  const params = new URLSearchParams(input.search);
  const override = params.get("quality");
  let tier: QualityTier;
  if (override === "high" || override === "low") {
    tier = override;
  } else if (input.stored === "high" || input.stored === "low") {
    tier = input.stored;
  } else if (
    input.coarsePointer ||
    (input.deviceMemory !== undefined && input.deviceMemory <= LOW_MEMORY_GB_THRESHOLD)
  ) {
    tier = "low";
  } else {
    tier = "high";
  }

  const dpr = Number.isFinite(input.devicePixelRatio) && input.devicePixelRatio > 0
    ? input.devicePixelRatio
    : 1;

  // Phase 19 D7: low tier trims GPU fill/shadow cost (1.5 DPR cap, no MSAA,
  // 1024 shadow map); high tier keeps today's desktop defaults.
  if (tier === "low") {
    return {
      tier: "low",
      maxPixelRatio: Math.min(dpr, LOW_DPR_CAP),
      antialias: false,
      shadowMapSize: LOW_SHADOW_MAP_SIZE,
    };
  }
  return {
    tier: "high",
    maxPixelRatio: Math.min(dpr, HIGH_DPR_CAP),
    antialias: true,
    shadowMapSize: HIGH_SHADOW_MAP_SIZE,
  };
}

/**
 * Compute the reload URL when a user switches rendering tiers from UI.
 * Updates `?quality=` when already present (or when storage is unavailable) and
 * preserves Studio mode when switching from Studio's scene tools.
 */
export function buildQualitySwitchUrl(
  href: string,
  tier: QualityTier,
  options: { readonly stayInStudio?: boolean; readonly forceQuery?: boolean } = {},
): string {
  const url = new URL(href);
  if (url.searchParams.has("quality") || options.forceQuery) {
    url.searchParams.set("quality", tier);
  }
  if (options.stayInStudio) {
    url.searchParams.set("studio", "1");
  }
  return url.toString();
}
