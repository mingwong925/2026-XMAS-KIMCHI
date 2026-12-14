/**
 * Swappable media stage for **Pet Kimchi** (ADR 0022 D2, Phase 28 arcade overhaul,
 * Phase 32 committed real Kimchi belly-petting video clips & layered FX stage).
 *
 * Preloads mobile-safe muted `<video playsInline>` clips deduplicated by source
 * for any state declared in `KimchiMediaManifest`, switching visibility with
 * zero frame gap. Defaults to the two committed 720×720 H.264/VP9 clips in
 * `public/games/pet-kimchi/videos/` (`pet-calm` for `idle`, `pet-lively` for
 * `happy`/`ecstatic`), holds the last active frame behind `.pk-video-fx` during
 * `attack`/`gameover` while keeping those manifest slots drop-in swappable, and
 * falls back automatically to the expressive animated SVG stage on load error.
 */

export type KimchiVideoState = "idle" | "happy" | "ecstatic" | "attack" | "gameover";

export interface KimchiVideoSourceItem {
  readonly src: string;
  readonly type: string;
}

export type KimchiVideoSource = string | readonly KimchiVideoSourceItem[];

export interface KimchiMediaManifest {
  readonly poster?: string;
  readonly videos: Partial<Record<KimchiVideoState, KimchiVideoSource>>;
}

/**
 * Default manifest backed by the committed 720×720 muted H.264 + VP9 clips
 * under `public/games/pet-kimchi/videos/`. `attack` and `gameover` remain
 * unset swappable slots so future dedicated clips can be dropped in without
 * changing callers.
 */
export const DEFAULT_KIMCHI_MEDIA_MANIFEST: KimchiMediaManifest = {
  poster: "/games/pet-kimchi/videos/poster.webp",
  videos: {
    idle: [
      { src: "/games/pet-kimchi/videos/pet-calm.mp4", type: "video/mp4" },
      { src: "/games/pet-kimchi/videos/pet-calm.webm", type: "video/webm" },
    ],
    happy: [
      { src: "/games/pet-kimchi/videos/pet-lively.mp4", type: "video/mp4" },
      { src: "/games/pet-kimchi/videos/pet-lively.webm", type: "video/webm" },
    ],
    ecstatic: [
      { src: "/games/pet-kimchi/videos/pet-lively.mp4", type: "video/mp4" },
      { src: "/games/pet-kimchi/videos/pet-lively.webm", type: "video/webm" },
    ],
    attack: [{ src: "/games/pet-kimchi/videos/hit.mp4", type: "video/mp4" }],
  },
};

const LOOPING_STATES = new Set<KimchiVideoState>(["idle", "happy", "ecstatic"]);
const ATTACK_FADE_OUT_AT_S = 1.0;

const STATE_PLAYBACK_RATES: Record<KimchiVideoState, number> = {
  idle: 1.0,
  happy: 1.05,
  ecstatic: 1.25,
  attack: 1.25,
  gameover: 1.0,
};

const STATE_MOODS: Record<KimchiVideoState, string> = {
  idle: "KIMCHI 望住你…",
  happy: "呼嚕呼嚕好開心！",
  ecstatic: "超級呼嚕模式！",
  attack: "",
  gameover: "唔俾摸喇！",
};

export function getMoodText(state: KimchiVideoState): string {
  return STATE_MOODS[state];
}

export function playbackRateForState(state: KimchiVideoState): number {
  return STATE_PLAYBACK_RATES[state];
}

function firstSourceUrl(source: KimchiVideoSource | undefined): string | null {
  if (!source) return null;
  if (typeof source === "string") {
    return source.length > 0 ? source : null;
  }
  const first = source[0]?.src;
  return first && first.length > 0 ? first : null;
}

function clipStemFromUrl(url: string): string | null {
  const clean = url.split(/[?#]/, 1)[0] ?? "";
  const basename = clean.slice(clean.lastIndexOf("/") + 1);
  if (!basename) return null;
  const stem = basename.replace(/\.[^.]+$/, "");
  return stem.length > 0 ? stem : null;
}

function sourceSignature(source: KimchiVideoSource): string {
  if (typeof source === "string") return `s:${source}`;
  return `a:${source.map((item) => `${item.type}|${item.src}`).join(";")}`;
}

/**
 * Pure clip identifier (`pet-calm`, `pet-lively`, etc.) for a given state and
 * manifest, or `null` when that state relies on the held-frame FX / fallback.
 */
export function resolveClipId(
  state: KimchiVideoState,
  manifest: KimchiMediaManifest = DEFAULT_KIMCHI_MEDIA_MANIFEST,
): string | null {
  const url = firstSourceUrl(manifest.videos[state]);
  return url ? clipStemFromUrl(url) : null;
}

const PLACEHOLDER_SVG = `
<svg class="pk-cat-svg" viewBox="0 0 480 270" preserveAspectRatio="xMidYMid slice" role="img" aria-label="辦公室貓貓 KIMCHI">
  <defs>
    <radialGradient id="pk-glow-idle" cx="50%" cy="48%" r="58%">
      <stop offset="0%" stop-color="#59a9ff" stop-opacity="0.68" />
      <stop offset="56%" stop-color="#1d56c4" stop-opacity="0.24" />
      <stop offset="100%" stop-color="#0e2d74" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="pk-glow-ecstatic" cx="50%" cy="46%" r="62%">
      <stop offset="0%" stop-color="#ffdf40" stop-opacity="0.72" />
      <stop offset="52%" stop-color="#38c8ff" stop-opacity="0.34" />
      <stop offset="100%" stop-color="#0e2d74" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="pk-glow-attack" cx="50%" cy="46%" r="62%">
      <stop offset="0%" stop-color="#ff2e3d" stop-opacity="0.78" />
      <stop offset="60%" stop-color="#9a070e" stop-opacity="0.34" />
      <stop offset="100%" stop-color="#0e2d74" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="pk-fur" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#ffbe6b" />
      <stop offset="100%" stop-color="#e58835" />
    </linearGradient>
    <linearGradient id="pk-cushion" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#e53935" />
      <stop offset="100%" stop-color="#9a070e" />
    </linearGradient>
  </defs>

  <rect class="pk-bg-aura pk-aura-idle" x="0" y="0" width="480" height="270" fill="url(#pk-glow-idle)" />
  <rect class="pk-bg-aura pk-aura-ecstatic" x="0" y="0" width="480" height="270" fill="url(#pk-glow-ecstatic)" />
  <rect class="pk-bg-aura pk-aura-attack" x="0" y="0" width="480" height="270" fill="url(#pk-glow-attack)" />

  <!-- Bright widescreen arcade festive string lights & bokeh -->
  <g class="pk-bokeh" opacity="0.82">
    <circle cx="84" cy="148" r="22" fill="#59a9ff" opacity="0.16" />
    <circle cx="404" cy="144" r="26" fill="#ffdf40" opacity="0.14" />
    <circle cx="144" cy="76" r="14" fill="#38c8ff" opacity="0.18" />
    <circle cx="348" cy="74" r="16" fill="#ff6b6b" opacity="0.14" />
    <path d="M -10 22 Q 120 62 240 28 Q 360 62 490 22" fill="none" stroke="#b9dcff" stroke-width="2" opacity="0.55" />
    <circle cx="48" cy="40" r="6.5" fill="#ffdf40" stroke="#15203b" stroke-width="1.5" />
    <circle cx="114" cy="46" r="5" fill="#38c8ff" stroke="#15203b" stroke-width="1.4" />
    <circle cx="178" cy="38" r="4.8" fill="#68ee38" stroke="#15203b" stroke-width="1.4" />
    <circle cx="302" cy="38" r="4.8" fill="#ffdf40" stroke="#15203b" stroke-width="1.4" />
    <circle cx="366" cy="46" r="5" fill="#ff6b6b" stroke="#15203b" stroke-width="1.4" />
    <circle cx="432" cy="40" r="6.5" fill="#38c8ff" stroke="#15203b" stroke-width="1.5" />
    <circle cx="36" cy="126" r="4" fill="#68ee38" opacity="0.72" />
    <circle cx="444" cy="122" r="4" fill="#ffdf40" opacity="0.75" />
    <circle cx="64" cy="212" r="4.5" fill="#ffdf40" opacity="0.52" />
    <circle cx="418" cy="208" r="4.5" fill="#38c8ff" opacity="0.52" />
  </g>

  <g transform="translate(60 4) scale(0.94)" transform-origin="240 120">
    <!-- Cushion -->
    <ellipse cx="180" cy="198" rx="134" ry="26" fill="#071a4a" opacity="0.48" />
    <ellipse cx="180" cy="184" rx="124" ry="25" fill="url(#pk-cushion)" stroke="#15203b" stroke-width="3.2" />
    <ellipse cx="180" cy="184" rx="118" ry="21" fill="none" stroke="#ffdf40" stroke-width="2" opacity="0.9" />
    <ellipse cx="180" cy="179" rx="102" ry="15" fill="#ff5a52" opacity="0.48" />

    <!-- Kimchi body group -->
    <g class="pk-cat-body">
      <!-- Tail -->
      <path class="pk-tail" d="M 232 168 C 282 164 304 128 284 104 C 274 92 258 100 264 112 C 272 128 258 148 228 154" fill="none" stroke="#15203b" stroke-width="19" stroke-linecap="round" />
      <path class="pk-tail" d="M 232 168 C 282 164 304 128 284 104 C 274 92 258 100 264 112 C 272 128 258 148 228 154" fill="none" stroke="#e58835" stroke-width="14" stroke-linecap="round" />
      <path class="pk-tail" d="M 284 104 C 278 97 268 98 264 106" fill="none" stroke="#fff6e6" stroke-width="7" stroke-linecap="round" />

      <!-- Torso -->
      <ellipse cx="180" cy="152" rx="60" ry="40" fill="url(#pk-fur)" stroke="#15203b" stroke-width="3" />
      <!-- Cream belly -->
      <ellipse cx="180" cy="160" rx="36" ry="25" fill="#fff6e6" />
      <!-- Ginger tabby patches -->
      <path d="M 132 138 Q 142 132 148 142 Q 138 148 128 144 Z" fill="#c96b22" opacity="0.72" />
      <path d="M 228 138 Q 218 132 212 142 Q 222 148 232 144 Z" fill="#c96b22" opacity="0.72" />

      <!-- Paws tucked neatly on cushion -->
      <ellipse cx="152" cy="179" rx="17" ry="10.5" fill="#fff6e6" stroke="#15203b" stroke-width="2.4" />
      <ellipse cx="208" cy="179" rx="17" ry="10.5" fill="#fff6e6" stroke="#15203b" stroke-width="2.4" />

      <!-- Crisp cartoon collar + golden bell -->
      <path d="M 145 126 Q 180 140 215 126" fill="none" stroke="#15203b" stroke-width="13" stroke-linecap="round" />
      <path d="M 145 126 Q 180 140 215 126" fill="none" stroke="#24a804" stroke-width="8.2" stroke-linecap="round" />
      <circle cx="180" cy="139" r="8" fill="#ffdf40" stroke="#15203b" stroke-width="2.4" />
      <circle cx="177.5" cy="136.5" r="2" fill="#fffbe0" />
      <circle cx="180" cy="141.5" r="1.8" fill="#8a5200" />

      <!-- Head -->
      <g class="pk-cat-head">
        <!-- Ears -->
        <g class="pk-ears-normal">
          <path d="M 134 84 L 126 42 L 160 64 Z" fill="#e58835" stroke="#15203b" stroke-width="3" stroke-linejoin="round" />
          <path d="M 136 78 L 132 52 L 152 66 Z" fill="#ffb8b8" />
          <path d="M 226 84 L 234 42 L 200 64 Z" fill="#e58835" stroke="#15203b" stroke-width="3" stroke-linejoin="round" />
          <path d="M 224 78 L 228 52 L 208 66 Z" fill="#ffb8b8" />
        </g>
        <!-- Flattened airplane ears during attack -->
        <g class="pk-ears-attack">
          <path d="M 136 88 L 98 72 L 154 66 Z" fill="#e58835" stroke="#15203b" stroke-width="3" stroke-linejoin="round" />
          <path d="M 224 88 L 262 72 L 206 66 Z" fill="#e58835" stroke="#15203b" stroke-width="3" stroke-linejoin="round" />
        </g>

        <!-- Head oval -->
        <ellipse cx="180" cy="92" rx="50" ry="40" fill="url(#pk-fur)" stroke="#15203b" stroke-width="3" />
        <!-- Forehead tabby M stripes -->
        <path d="M 167 60 L 171 71 M 180 57 L 180 71 M 193 60 L 189 71" stroke="#b65d1e" stroke-width="3.4" stroke-linecap="round" />
        <!-- Cream muzzle -->
        <ellipse cx="180" cy="105" rx="23" ry="15.5" fill="#fff6e6" />

        <!-- Tiny festive Santa hat perched jauntily -->
        <g class="pk-hat" transform="translate(182 42) rotate(8)">
          <path d="M -22 14 C -14 -8 6 -16 24 -2 C 16 1 12 8 18 14 Z" fill="#f1051c" stroke="#15203b" stroke-width="2.6" stroke-linejoin="round" />
          <rect x="-24" y="10" width="44" height="8.5" rx="4.25" fill="#ffffff" stroke="#15203b" stroke-width="2.2" />
          <circle cx="24" cy="-2" r="5.8" fill="#ffffff" stroke="#15203b" stroke-width="2.2" />
        </g>

        <!-- Whiskers -->
        <g stroke="#15203b" stroke-width="1.8" stroke-linecap="round" opacity="0.72">
          <path d="M 140 100 L 114 96 M 140 106 L 112 108 M 143 111 L 118 118" />
          <path d="M 220 100 L 246 96 M 220 106 L 248 108 M 217 111 L 242 118" />
        </g>

        <!-- Rosy cheeks (happy / ecstatic) -->
        <g class="pk-cheeks">
          <ellipse cx="145" cy="104" rx="9.5" ry="5.2" fill="#ff6b8b" opacity="0.72" />
          <ellipse cx="215" cy="104" rx="9.5" ry="5.2" fill="#ff6b8b" opacity="0.72" />
        </g>

        <!-- Eyes: idle -->
        <g class="pk-face pk-face-idle">
          <ellipse cx="161" cy="89" rx="7.5" ry="8.5" fill="#15203b" />
          <ellipse cx="199" cy="89" rx="7.5" ry="8.5" fill="#15203b" />
          <circle cx="158.5" cy="86" r="2.8" fill="#ffffff" />
          <circle cx="196.5" cy="86" r="2.8" fill="#ffffff" />
          <path d="M 173 105 Q 176.5 109 180 105 Q 183.5 109 187 105" fill="none" stroke="#15203b" stroke-width="2.2" stroke-linecap="round" />
        </g>

        <!-- Eyes: happy -->
        <g class="pk-face pk-face-happy">
          <path d="M 152 90 Q 161 80 170 90" fill="none" stroke="#15203b" stroke-width="3.4" stroke-linecap="round" />
          <path d="M 190 90 Q 199 80 208 90" fill="none" stroke="#15203b" stroke-width="3.4" stroke-linecap="round" />
          <path d="M 171 104 Q 175.5 111 180 104 Q 184.5 111 189 104" fill="none" stroke="#15203b" stroke-width="2.4" stroke-linecap="round" />
        </g>

        <!-- Eyes: ecstatic -->
        <g class="pk-face pk-face-ecstatic">
          <path d="M 161 79 L 163.5 86 L 171 88.5 L 163.5 91 L 161 98 L 158.5 91 L 151 88.5 L 158.5 86 Z" fill="#ffdf40" stroke="#15203b" stroke-width="1.6" />
          <path d="M 199 79 L 201.5 86 L 209 88.5 L 201.5 91 L 199 98 L 196.5 91 L 189 88.5 L 196.5 86 Z" fill="#ffdf40" stroke="#15203b" stroke-width="1.6" />
          <path d="M 171 103 Q 180 116 189 103 Z" fill="#ff5a6e" stroke="#15203b" stroke-width="2" stroke-linejoin="round" />
        </g>

        <!-- Eyes: attack -->
        <g class="pk-face pk-face-attack">
          <path d="M 151 83 L 170 89" stroke="#15203b" stroke-width="3.5" stroke-linecap="round" />
          <path d="M 209 83 L 190 89" stroke="#15203b" stroke-width="3.5" stroke-linecap="round" />
          <ellipse cx="161" cy="91" rx="7.5" ry="6.5" fill="#ffdf40" stroke="#15203b" stroke-width="2" />
          <ellipse cx="199" cy="91" rx="7.5" ry="6.5" fill="#ffdf40" stroke="#15203b" stroke-width="2" />
          <rect x="159.5" y="85.5" width="3" height="11" rx="1.5" fill="#15203b" />
          <rect x="197.5" y="85.5" width="3" height="11" rx="1.5" fill="#15203b" />
          <path d="M 169 107 Q 180 99 191 107 L 188 114 Q 180 110 172 114 Z" fill="#c61626" stroke="#15203b" stroke-width="2" />
          <path d="M 173 105 L 175 110 M 187 105 L 185 110" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" />
        </g>

        <!-- Eyes: gameover -->
        <g class="pk-face pk-face-gameover">
          <path d="M 152 88 L 170 88" stroke="#15203b" stroke-width="3.2" stroke-linecap="round" />
          <path d="M 190 88 L 208 88" stroke="#15203b" stroke-width="3.2" stroke-linecap="round" />
          <circle cx="163" cy="92" r="3.2" fill="#15203b" />
          <circle cx="201" cy="92" r="3.2" fill="#15203b" />
          <path d="M 173 109 Q 180 104 187 109" fill="none" stroke="#15203b" stroke-width="2.4" stroke-linecap="round" />
        </g>

        <!-- Pink nose -->
        <polygon points="175,98 185,98 180,103" fill="#ff6b8b" stroke="#15203b" stroke-width="1.2" stroke-linejoin="round" />
      </g>
    </g>

    <!-- Floating purr hearts (happy / ecstatic) -->
    <g class="pk-hearts-fx">
      <path class="pk-fx-heart pk-h1" d="M 86 108 C 86 100 74 100 74 108 C 74 116 86 122 86 126 C 86 122 98 116 98 108 C 98 100 86 100 86 108 Z" fill="#ff5a7a" stroke="#15203b" stroke-width="1.6" />
      <path class="pk-fx-heart pk-h2" d="M 276 98 C 276 91 266 91 266 98 C 266 105 276 110 276 114 C 276 110 286 105 286 98 C 286 91 276 91 276 98 Z" fill="#ffdf40" stroke="#15203b" stroke-width="1.6" />
      <path class="pk-fx-heart pk-h3" d="M 106 54 C 106 48 98 48 98 54 C 98 60 106 64 106 67 C 106 64 114 60 114 54 C 114 48 106 48 106 54 Z" fill="#38c8ff" stroke="#15203b" stroke-width="1.4" />
      <path class="pk-fx-heart pk-h4" d="M 258 52 C 258 46 250 46 250 52 C 250 58 258 62 258 65 C 258 62 266 58 266 52 C 266 46 258 46 258 52 Z" fill="#ff5a7a" stroke="#15203b" stroke-width="1.4" />
    </g>

    <!-- Grumpy huff cloud on gameover -->
    <g class="pk-huff-fx">
      <path d="M 254 74 C 248 62 264 52 274 62 C 286 56 298 68 288 78 C 296 88 280 96 270 88 C 260 94 248 84 254 74 Z" fill="#ffffff" stroke="#15203b" stroke-width="2.2" opacity="0.95" />
      <path d="M 264 70 L 280 80 M 280 70 L 264 80" stroke="#e53935" stroke-width="3" stroke-linecap="round" />
    </g>
  </g>
</svg>
`;

const VIDEO_FX_SVG = `
<svg class="pk-fx-svg" viewBox="0 0 360 360" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <!-- Floating purr hearts (happy / ecstatic) rising from bottom along left & right frame margins -->
  <g class="pk-vfx-hearts">
    <g transform="translate(46 306)">
      <path class="pk-vfx-heart pk-vh1" d="M 0 -7.5 C -4.5 -21 -24 -21 -24 -3 C -24 12 -9 19.5 0 24 C 9 19.5 24 12 24 -3 C 24 -21 4.5 -21 0 -7.5 Z" fill="#ff7eb6" />
    </g>
    <g transform="translate(314 316)">
      <path class="pk-vfx-heart pk-vh2" d="M 0 -7 C -4.5 -19.5 -22.5 -19.5 -22.5 -3 C -22.5 10.5 -7.5 18 0 22.5 C 7.5 18 22.5 10.5 22.5 -3 C 22.5 -19.5 4.5 -19.5 0 -7 Z" fill="#ff9ac9" />
    </g>
    <g transform="translate(74 328)">
      <path class="pk-vfx-heart pk-vh3" d="M 0 -6 C -3.8 -16.5 -18 -16.5 -18 -2.3 C -18 9 -6.8 15 0 18.8 C 6.8 15 18 9 18 -2.3 C 18 -16.5 3.8 -16.5 0 -6 Z" fill="#ffb3d6" />
    </g>
    <g transform="translate(286 296)">
      <path class="pk-vfx-heart pk-vh4" d="M 0 -6 C -3.8 -16.5 -18 -16.5 -18 -2.3 C -18 9 -6.8 15 0 18.8 C 6.8 15 18 9 18 -2.3 C 18 -16.5 3.8 -16.5 0 -6 Z" fill="#ff6ba8" />
    </g>
    <g transform="translate(36 276)">
      <path class="pk-vfx-heart pk-vh5" d="M 0 -5.2 C -3 -14.2 -15.8 -14.2 -15.8 -1.5 C -15.8 7.5 -6 12.8 0 15.8 C 6 12.8 15.8 7.5 15.8 -1.5 C 15.8 -14.2 3 -14.2 0 -5.2 Z" fill="#ff9ac9" />
    </g>
    <g transform="translate(324 280)">
      <path class="pk-vfx-heart pk-vh6" d="M 0 -5.2 C -3 -14.2 -15.8 -14.2 -15.8 -1.5 C -15.8 7.5 -6 12.8 0 15.8 C 6 12.8 15.8 7.5 15.8 -1.5 C 15.8 -14.2 3 -14.2 0 -5.2 Z" fill="#ff7eb6" />
    </g>
  </g>

  <image class="pk-vfx-claws" href="/games/pet-kimchi/images/hit-tiny.webp" x="27" y="82" width="306" height="196" />

  <!-- Grumpy huff cloud badge on gameover -->
  <g class="pk-vfx-huff">
    <path d="M 272 64 C 264 48 286 35 299 48 C 315 40 331 56 318 69 C 328 82 308 93 294 82 C 280 90 264 78 272 64 Z" fill="#ffffff" stroke="#15203b" stroke-width="3" opacity="0.96" />
    <path d="M 285 57 L 307 72 M 307 57 L 285 72" stroke="#e53935" stroke-width="4.2" stroke-linecap="round" />
  </g>
</svg>
`;

interface VideoSlot {
  readonly clipId: string;
  readonly element: HTMLVideoElement;
  ready: boolean;
  failed: boolean;
}

export class KimchiMediaStage {
  readonly element: HTMLDivElement;
  private readonly videoFx: HTMLDivElement;
  private readonly callout: HTMLSpanElement;
  private readonly rating = document.createElement("img");
  private readonly comboBadge: HTMLDivElement;
  private readonly comboCount: HTMLSpanElement;
  private readonly stateSlots = new Map<KimchiVideoState, VideoSlot>();
  private readonly uniqueSlots: VideoSlot[] = [];
  private lastReadySlot: VideoSlot | null = null;
  private state: KimchiVideoState = "idle";
  private muted = false;
  private paused = false;
  private calloutTimer: ReturnType<typeof setTimeout> | undefined;
  private attackFadeTimer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  constructor(manifest: KimchiMediaManifest = DEFAULT_KIMCHI_MEDIA_MANIFEST) {
    this.element = document.createElement("div");
    this.element.className = "pk-media";
    this.element.dataset.mediaState = this.state;
    this.element.dataset.mediaMode = "placeholder";
    this.element.dataset.mediaClip = "";

    const placeholder = document.createElement("div");
    placeholder.className = "pk-placeholder";
    placeholder.innerHTML = PLACEHOLDER_SVG;
    this.element.append(placeholder);

    const videoLayer = document.createElement("div");
    videoLayer.className = "pk-video-layer";
    this.element.append(videoLayer);

    const slotsBySignature = new Map<string, VideoSlot>();

    for (const key of Object.keys(manifest.videos) as KimchiVideoState[]) {
      const source = manifest.videos[key];
      const primaryUrl = firstSourceUrl(source);
      if (!source || !primaryUrl) continue;

      const signature = sourceSignature(source);
      const existing = slotsBySignature.get(signature);
      if (existing) {
        this.stateSlots.set(key, existing);
        continue;
      }

      const clipId = clipStemFromUrl(primaryUrl) ?? key;
      const video = document.createElement("video");
      video.className = "pk-video";
      video.autoplay = true;
      video.setAttribute("autoplay", "");
      video.playsInline = true;
      video.setAttribute("playsinline", "");
      video.setAttribute("webkit-playsinline", "");
      video.preload = "auto";
      video.loop = LOOPING_STATES.has(key);
      video.muted = true;
      video.defaultMuted = true;
      video.setAttribute("muted", "");
      if (manifest.poster) video.poster = manifest.poster;
      video.setAttribute("aria-hidden", "true");

      const slot: VideoSlot = { clipId, element: video, ready: false, failed: false };
      const handleReady = (): void => {
        if (this.disposed || (slot.ready && !slot.failed)) return;
        slot.ready = true;
        slot.failed = false;
        this.syncMediaVisibility();
      };
      const handleFailed = (): void => {
        if (this.disposed) return;
        slot.failed = true;
        slot.ready = false;
        if (this.lastReadySlot === slot) this.lastReadySlot = null;
        this.syncMediaVisibility();
      };

      video.addEventListener("loadeddata", handleReady);
      video.addEventListener("canplay", handleReady);
      video.addEventListener("playing", handleReady);
      if (key === "attack") {
        const handleAttackProgress = (): void => {
          if (this.disposed || this.state !== "attack") return;
          if (video.currentTime >= ATTACK_FADE_OUT_AT_S) {
            video.classList.add("is-fading-out");
            this.clearAttackFadeTimer();
          }
        };
        video.addEventListener("timeupdate", handleAttackProgress);
        video.addEventListener("ended", () => {
          if (this.disposed || this.state !== "attack") return;
          video.classList.add("is-fading-out");
          this.clearAttackFadeTimer();
        });
      }

      if (typeof source === "string") {
        video.src = source;
        video.addEventListener("error", handleFailed);
      } else {
        let lastSourceEl: HTMLSourceElement | null = null;
        for (const item of source) {
          const sourceEl = document.createElement("source");
          sourceEl.src = item.src;
          sourceEl.type = item.type;
          video.append(sourceEl);
          lastSourceEl = sourceEl;
        }
        lastSourceEl?.addEventListener("error", handleFailed);
        video.addEventListener("error", handleFailed);
      }

      videoLayer.append(video);
      video.load();
      if (video.readyState >= 2) {
        slot.ready = true;
      }
      slotsBySignature.set(signature, slot);
      this.uniqueSlots.push(slot);
      this.stateSlots.set(key, slot);
    }

    this.videoFx = document.createElement("div");
    this.videoFx.className = "pk-video-fx";
    this.videoFx.dataset.pkVideoFx = "";
    this.videoFx.setAttribute("aria-hidden", "true");
    const vignette = document.createElement("div");
    vignette.className = "pk-fx-vignette";
    this.videoFx.append(vignette);
    this.videoFx.insertAdjacentHTML("beforeend", VIDEO_FX_SVG);

    this.callout = document.createElement("span");
    this.callout.className = "pk-callout";
    this.callout.hidden = true;

    this.comboBadge = document.createElement("div");
    this.comboBadge.className = "pk-combo";
    this.comboBadge.dataset.pkCombo = "";
    this.comboBadge.dataset.tier = "0";
    this.comboBadge.setAttribute("aria-hidden", "true");
    this.comboBadge.hidden = true;
    this.comboCount = document.createElement("span");
    this.comboCount.className = "pk-combo-count";
    this.comboCount.textContent = "0";
    const comboLabel = document.createElement("span");
    comboLabel.className = "pk-combo-label";
    comboLabel.textContent = "COMBO";
    this.comboBadge.append(this.comboCount, comboLabel);

    this.rating.className = "pk-rating";
    this.rating.hidden = true;
    this.element.append(this.videoFx, this.callout, this.comboBadge, this.rating);
    this.syncMediaVisibility();
  }

  get currentState(): KimchiVideoState {
    return this.state;
  }

  setState(next: KimchiVideoState): void {
    if (this.disposed) return;
    const changed = this.state !== next;
    this.state = next;
    this.element.dataset.mediaState = next;
    if (!changed) return;
    this.syncMediaVisibility(next === "attack");
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.disposed) return;
    this.syncMediaVisibility();
  }

  setPaused(paused: boolean): void {
    if (this.disposed || this.paused === paused) return;
    this.paused = paused;
    this.syncMediaVisibility();
  }

  /**
   * Call inside a user gesture (tap / click) so mobile Safari and Low Power
   * Mode unlock and decode muted `<video>` clips that ignore `preload="auto"`.
   */
  unlock(): void {
    if (this.disposed) return;
    const targetSlot = this.stateSlots.get(this.state) ?? null;
    for (const slot of this.uniqueSlots) {
      if (slot.failed) continue;
      const isTarget = slot === targetSlot;
      if (slot.ready && (!isTarget || this.paused || !slot.element.paused)) continue;
      slot.element.muted = true;
      const playPromise = slot.element.play();
      if (playPromise && typeof playPromise.then === "function") {
        playPromise
          .then(() => {
            if (this.disposed) return;
            if (!slot.ready && slot.element.readyState >= 2) {
              slot.ready = true;
              this.syncMediaVisibility();
              return;
            }
            if (this.paused || slot !== this.stateSlots.get(this.state)) {
              slot.element.pause();
            }
          })
          .catch(() => undefined);
      }
    }
  }

  flashCallout(text: string, tone: "score" | "streak" | "attack" = "score", speedBonus?: number): void {
    if (this.disposed) return;
    this.rating.hidden = true;
    if (speedBonus !== undefined) {
      const grade = speedBonus >= 70 ? "PERFECT" : speedBonus >= 40 ? "GREAT" : "GOOD";
      this.rating.alt = grade;
      this.rating.src = `/games/pet-kimchi/images/${grade}-tiny.png`;
    }
    this.callout.textContent = text;
    this.callout.dataset.tone = tone;
    this.callout.hidden = false;
    // Re-trigger entry animation when two callouts land back-to-back.
    this.callout.classList.remove("is-pop");
    void this.callout.offsetWidth;
    this.callout.classList.add("is-pop");
    this.rating.hidden = speedBonus === undefined;
    if (this.calloutTimer !== undefined) clearTimeout(this.calloutTimer);
    this.calloutTimer = setTimeout(() => {
      this.callout.hidden = true;
      this.rating.hidden = true;
      this.calloutTimer = undefined;
    }, 950);
  }

  setCombo(count: number): void {
    if (this.disposed) return;
    if (count < 2) {
      this.comboBadge.hidden = true;
      this.comboBadge.dataset.tier = "0";
      this.comboBadge.classList.remove("is-pop");
      return;
    }
    this.comboCount.textContent = String(count);
    this.comboBadge.dataset.tier = count >= 28 ? "3" : count >= 16 ? "2" : count >= 8 ? "1" : "0";
    this.comboBadge.hidden = false;
    this.comboBadge.classList.remove("is-pop");
    void this.comboBadge.offsetWidth;
    this.comboBadge.classList.add("is-pop");
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearAttackFadeTimer();
    if (this.calloutTimer !== undefined) {
      clearTimeout(this.calloutTimer);
      this.calloutTimer = undefined;
    }
    for (const slot of this.uniqueSlots) {
      slot.element.pause();
      slot.element.replaceChildren();
      slot.element.removeAttribute("src");
      slot.element.removeAttribute("poster");
      slot.element.load();
    }
    this.uniqueSlots.length = 0;
    this.stateSlots.clear();
    this.lastReadySlot = null;
    this.element.remove();
  }

  private clearAttackFadeTimer(): void {
    if (this.attackFadeTimer !== undefined) {
      clearTimeout(this.attackFadeTimer);
      this.attackFadeTimer = undefined;
    }
  }

  private scheduleAttackFade(video: HTMLVideoElement): void {
    this.clearAttackFadeTimer();
    if (this.disposed || this.paused || this.state !== "attack") return;
    const rate = video.playbackRate > 0 ? video.playbackRate : 1;
    const remainingMs = ((ATTACK_FADE_OUT_AT_S - video.currentTime) / rate) * 1000;
    if (remainingMs <= 0) {
      video.classList.add("is-fading-out");
      return;
    }
    this.attackFadeTimer = setTimeout(() => {
      this.attackFadeTimer = undefined;
      if (this.disposed || this.paused || this.state !== "attack") return;
      video.classList.add("is-fading-out");
    }, remainingMs);
  }

  private findFallbackReadySlot(): VideoSlot | null {
    if (this.lastReadySlot && this.lastReadySlot.ready && !this.lastReadySlot.failed) {
      return this.lastReadySlot;
    }
    const idleSlot = this.stateSlots.get("idle");
    if (idleSlot && idleSlot.ready && !idleSlot.failed) return idleSlot;
    for (const slot of this.uniqueSlots) {
      if (slot.ready && !slot.failed) return slot;
    }
    return null;
  }

  private syncMediaVisibility(restart = false): void {
    const directSlot = this.stateSlots.get(this.state);
    let activeSlot: VideoSlot | null = null;
    let freezeFrame = false;

    if (directSlot) {
      if (directSlot.ready && !directSlot.failed) {
        activeSlot = directSlot;
        if (LOOPING_STATES.has(this.state)) {
          this.lastReadySlot = directSlot;
        }
      } else if (!directSlot.failed) {
        // Hold the previous ready frame briefly while the next clip decodes so
        // transitions never flash the SVG fallback unnecessarily.
        const held = this.findFallbackReadySlot();
        if (held) {
          activeSlot = held;
          freezeFrame = true;
        }
        // Nudge mobile browsers that defer loading until play() is requested.
        if (!this.paused && directSlot.element.paused) {
          directSlot.element.muted = true;
          directSlot.element.play().catch(() => undefined);
        }
      }
    } else {
      // States without a dedicated clip (default `gameover`) freeze
      // the last active video frame underneath `.pk-video-fx`.
      const held = this.findFallbackReadySlot();
      if (held) {
        activeSlot = held;
        freezeFrame = true;
      }
    }

    const useVideo = activeSlot !== null;
    const isAttackClip = this.state === "attack" && activeSlot !== null && activeSlot === directSlot;
    const underlaySlot = isAttackClip ? this.findFallbackReadySlot() : null;
    this.element.dataset.mediaMode = useVideo ? "video" : "placeholder";
    this.element.dataset.mediaClip = activeSlot ? activeSlot.clipId : "";

    const isLoopingState = LOOPING_STATES.has(this.state);
    const targetRate = playbackRateForState(this.state);

    if (!isAttackClip || this.paused) {
      this.clearAttackFadeTimer();
    }

    for (const slot of this.uniqueSlots) {
      const active = useVideo && slot === activeSlot;
      const underlay = !active && underlaySlot !== null && slot === underlaySlot;
      slot.element.setAttribute("aria-hidden", active || underlay ? "false" : "true");
      slot.element.classList.toggle("is-active", active);
      slot.element.classList.toggle("is-underlay", underlay);
      if (!active || restart) {
        slot.element.classList.remove("is-fading-out");
      }
      if (!active) {
        slot.element.pause();
        continue;
      }

      if (freezeFrame || this.paused) {
        slot.element.pause();
        continue;
      }

      slot.element.loop = isLoopingState;
      slot.element.playbackRate = targetRate;
      slot.element.muted = isLoopingState || this.muted;

      if (restart) {
        try {
          slot.element.currentTime = 0;
        } catch {
          // Seek can fail before metadata settles; safe to ignore.
        }
      }

      if (isAttackClip) {
        this.scheduleAttackFade(slot.element);
      }

      if (slot.element.paused) {
        const playPromise = slot.element.play();
        if (playPromise && typeof playPromise.catch === "function") {
          playPromise.catch(() => {
            // Mobile autoplay fallback: retry muted if unmuted playback was blocked.
            if (!slot.element.muted) {
              slot.element.muted = true;
              slot.element.play().catch(() => undefined);
            }
          });
        }
      }
    }
  }
}
