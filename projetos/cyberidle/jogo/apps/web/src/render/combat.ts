import { AnimatedSprite, Application, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import { itemsById, monstersById, mountsByServerId } from '@tibia-idle/data';
import type { SimEvent } from '@tibia-idle/sim';
import type { ActiveMonsterView } from '../api/types.js';
import { DIRECTION_NORTH, DIRECTION_SOUTH, DIRECTION_WEST, GROUP_IDLE, GROUP_MOVING, loadAtlas, type Atlas } from './atlas.js';
import { attackAnimationSpeed, loadAttackFrames, preloadAttackFrames } from './attackEffects.js';
import { burstsFor, damageTint, isCustomMeleeSwing, magicEffectId, outgoingDamageTint } from './effects.js';
import { missileAim, shootEffectId } from './missiles.js';
import { recoloredFrames, appearancePoseKey, creatureRecolorAppearance, tibiaColor } from './outfit.js';
import { escalaJogador, temArteIa, temArteIaMonstro, quadrosJogador, quadrosMonstro, type JogadorGerado, type MonstroGerado } from './neonAtores.js';
import { paintDecorations, paintHuntRegion, paintHuntScene, paradasDaHunt } from './scenes.js';
import {
  chebyshev, faceOf, MONSTER_STEP_MS, PLAYER_STEP_MS, spawnTile, stepToward, surroundGoal,
} from './walk.js';
import {

  ammoAreaOffsets,
  combatAreaOffsets,
  meleeSurroundSpots,
  PLAYER_TILE,
  type AmmoAreaShape,
  type CombatAreaId,
} from '@tibia-idle/sim';

/** "Reduzir movimento" do sistema (lido a cada quadro: vale na hora em que a pessoa muda).
 * Revisão de interface, Lab Hub, Claude (Opus 5.5), 22/12/2026. */
const consultaMovimento = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
function menosMovimento(): boolean {
  return consultaMovimento?.matches ?? false;
}


const TILE = 32;
/** Cyberidle: tank da party = Street Samurai (Knight/Elite Knight), como em server/src/game.ts. */
const ehTanque = (vocationId: number | undefined) => vocationId === 4 || vocationId === 8;
/** SQM do tank: colado no líder (PLAYER_TILE 6,5), na diagonal da frente. */
const LUGAR_TANQUE: [number, number] = [5, 6];
const ESCALA_GERADO = 0.92; // desenho gerado é feito em 48 px (neonAtores.ts v2)
const COLS = 13;
const ROWS = 11;
const SCALE = 2;

/** Ciborgue gerado com a classe e as cores do Outfit (cabeça, corpo, pernas). */
function jogadorGerado(vocationId: number, appearance?: PlayerView['appearance']): SpriteEntry['gerado'] {
  return {
    jogador: {
      vocationId,
      corCabeca: appearance ? tibiaColor(appearance.head) : undefined,
      corCorpo: appearance ? tibiaColor(appearance.body) : undefined,
      corPernas: appearance ? tibiaColor(appearance.legs) : undefined,
      corNeon: appearance?.corNeon ?? 0,
    },
  };
}

export const VOCATION_LOOK: Record<number, number> = {
  1: 130,
  2: 144,
  3: 137,
  4: 131,
  5: 130,
  6: 144,
  7: 137,
  8: 131,
  9: 128,
  10: 128,
};

interface SpriteEntry {
  root: Container;
  sprite: AnimatedSprite;
  label: Text;
  bar: Graphics;
  manaBar?: Graphics;
  lastHealth: number;
  aura?: Graphics;
  mountSprite?: AnimatedSprite;
  mountId?: number;
  vitals: boolean;
  tileX: number;
  tileY: number;
  fromX: number;
  fromY: number;
  destX: number;
  destY: number;
  /** Sim AoE seat (Crystal splash). When set, walk here instead of free surround. */
  standX?: number;
  standY?: number;
  walkLeft: number;
  stepMs: number;
  lookType: number;
  atlas: Atlas | null;
  appearance?: PlayerView['appearance'];
  appearanceKey?: string;
  direction: number;
  scaleX: number;
  moving: boolean;
  stationary?: boolean;
  /** Cyberidle: desenho gerado por código (neonAtores.ts) no lugar do sprite original. */
  gerado?: { monstro?: MonstroGerado; jogador?: JogadorGerado };
  /** Se o desenho atual já é a arte da IA (para trocar quando a imagem terminar de carregar). */
  iaVista?: boolean;
}

export interface PlayerView {
  name: string;
  vocationId: number;
  health: number;
  maxHealth: number;
  mana: number;
  maxMana: number;
  appearance?: { outfit: number; head: number; body: number; legs: number; feet: number; aura?: number; mount?: number; addons?: number; corNeon?: number };
}

/** BaiakIdle game-window name: lime fill, heavy black outline. */
const NAME_STYLE = {
  fill: 0x00ff00,
  fontFamily: 'Verdana, Geneva, Tahoma, sans-serif',
  fontSize: 9,
  fontWeight: 'bold' as const,
  stroke: { color: 0x000000, width: 3, join: 'round' as const },
  dropShadow: {
    color: 0x000000,
    alpha: 1,
    blur: 0,
    distance: 1,
    angle: Math.PI / 2,
  },
  align: 'center' as const,
  letterSpacing: 0.2,
  padding: 4,
};

/** Compact HP plate under the name (same for players and creatures). */
const BAR_WIDTH = 27;
const BAR_HEIGHT = 4;
const NAME_TO_BAR = 1;
const BAR_TO_HEAD = 2;
const NAME_GREEN = 0x00ff00;
const NAME_YELLOW = 0xffff00;
const NAME_RED = 0xff2020;
const HP_GREEN = 0x00ff00;
const HP_YELLOW = 0xe8c800;
const HP_RED = 0xe02020;
const BAR_EMPTY = 0x000000;
const HEAD_CACHE = new Map<number, number>();
const BOUNDS_CACHE = new Map<number, { minX: number; maxX: number; maxY: number }>();

/**
 * Tibia-style cave viewport: tiled floor, fence, player in the middle.
 * Creatures walk toward the player and the player walks toward the pack.
 */
export class CombatScene {
  private app: Application | null = null;
  private creatures: Atlas | null = null;
  private outfits: Atlas | null = null;
  private mounts: Atlas | null = null;
  private tiles: Atlas | null = null;
  private effects: Atlas | null = null;
  private missiles: Atlas | null = null;
  private world: Container | null = null;
  private floor: Container | null = null;
  private actors: Container | null = null;
  private fx: Container | null = null;
  private shots: Array<{
    sprite: Sprite;
    life: number;
    duration: number;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    onHit?: () => void;
  }> = [];
  private sprites = new Map<number, SpriteEntry>();
  private allies = new Map<string, SpriteEntry>();
  private player: SpriteEntry | null = null;
  private floaters: Array<{ text: Text; life: number; maxLife: number; driftX: number }> = [];
  /** Stack index per creature so AOE numbers don't sit on top of each other. */
  private floatStacks = new Map<string, number>();
  private huntId = '';
  private decorations: string[] = [];
  /**
   * Troca de wave (Cyberidle, Lab Hub - Claude Opus 5.5): o chão é uma região contínua do
   * mapa, maior que a tela. Na troca a câmera anda 2-4 SQMs até a próxima parada, no passo
   * do personagem (que anda no lugar, como no Tibia), e aparece o letreiro "WAVE N". Os
   * monstros da wave nova só entram quando ele chega, vindo das bordas.
   */
  private deco: Container | null = null;
  private parada = 0;
  private ondaAtual = 0;
  private camera: { de: [number, number]; para: [number, number]; t: number; dur: number } | null = null;
  private letreiro: { text: Text; life: number; maxLife: number } | null = null;
  private dead = false;
  private host: HTMLElement | null = null;
  private mounting: Promise<void> | null = null;

  private alive(): boolean {
    return !this.dead && Boolean(this.app && this.world && this.actors && !this.actors.destroyed);
  }

  async mount(host: HTMLElement): Promise<void> {
    this.host = host;
    this.dead = false;
    if (this.app) {
      this.attach(host);
      return;
    }
    this.mounting ??= this.boot();
    await this.mounting;
    if (this.dead || !this.app) return;
    if (this.host) this.attach(this.host);
  }

  /** Pull the canvas out of the DOM without touching the shared GPU atlases. */
  detach(): void {
    const canvas = this.app?.canvas;
    if (canvas?.parentElement) canvas.parentElement.removeChild(canvas);
  }

  private attach(host: HTMLElement): void {
    if (!this.app) return;
    if (this.app.canvas.parentElement !== host) host.appendChild(this.app.canvas);
    this.app.ticker.start();
  }

  private disposeApp(app: Application): void {
    // Never pass `true`: Pixi treats that as releaseGlobalResources and wipes
    // every atlas texture. React Strict Mode would then remount a blank scene.
    try {
      app.destroy({ removeView: true }, { children: true });
    } catch {
      /* already gone */
    }
  }

  private async boot(): Promise<void> {
    const app = new Application();
    const width = COLS * TILE * SCALE;
    const height = ROWS * TILE * SCALE;
    await app.init({
      background: '#0a0c10',
      antialias: false,
      width,
      height,
      resolution: 1,
      roundPixels: true,
    });
    if (this.dead) {
      this.disposeApp(app);
      this.mounting = null;
      return;
    }
    app.canvas.style.imageRendering = 'pixelated';
    this.app = app;

    const world = new Container();
    world.scale.set(SCALE);
    app.stage.addChild(world);
    this.world = world;
    this.actors = new Container();
    this.actors.sortableChildren = true;
    world.addChild(this.actors);
    this.fx = new Container();
    this.fx.sortableChildren = true;
    world.addChild(this.fx);

    const [creatures, outfits, mounts, tiles, effects, missiles] = await Promise.all([
      loadAtlas('creatures').catch(() => null),
      loadAtlas('outfits').catch(() => null),
      loadAtlas('mounts').catch(() => null),
      loadAtlas('tiles').catch(() => null),
      loadAtlas('effects').catch(() => null),
      loadAtlas('missiles').catch(() => null),
    ]);
    if (this.dead) {
      this.disposeApp(app);
      this.app = null;
      this.world = null;
      this.actors = null;
      this.fx = null;
      this.mounting = null;
      return;
    }
    this.creatures = creatures;
    this.outfits = outfits ?? creatures;
    this.mounts = mounts;
    this.tiles = tiles;
    this.effects = effects;
    this.missiles = missiles;
    void preloadAttackFrames().catch(() => { /* optional */ });
    if (this.huntId) this.paintFloor(this.huntId);
    app.ticker.add((ticker) => {
      if (this.dead || !this.alive()) return;
      try {
        this.tickCamera(ticker.deltaMS);
        this.tickWalk(ticker.deltaMS);
        this.tickFloaters(ticker.deltaMS);
        this.tickLetreiro(ticker.deltaMS);
        this.tickShots(ticker.deltaMS);
      } catch (error) {
        console.error('combat tick', error);
      }
    });
  }

  setHunt(huntId: string): void {
    const changed = this.huntId !== huntId;
    this.huntId = huntId;
    if (changed) {
      this.parada = 0;
      this.ondaAtual = 0;
      this.camera = null;
    }
    if (!this.alive()) return;
    if (changed) this.clearMonsterSprites();
    if (!changed && this.floor) return;
    if (this.player) {
      this.placeAt(this.player, PLAYER_TILE.x, PLAYER_TILE.y);
      this.face(this.player, 0, 1, false);
    }
    if (this.world) this.paintFloor(huntId);
  }

  /** Drop actors/events from a previous character without tearing down the GPU app. */
  resetViewport(): void {
    this.clearMonsterSprites();
    this.ondaAtual = 0;
    this.camera = null;
    if (this.letreiro) {
      try { this.letreiro.text.destroy(); } catch { /* already gone */ }
      this.letreiro = null;
    }
    for (const entry of this.allies.values()) {
      try { entry.root.destroy({ children: true }); } catch { /* already gone */ }
    }
    this.allies.clear();
    if (this.player) {
      try { this.player.root.destroy({ children: true }); } catch { /* already gone */ }
      this.player = null;
    }
    this.floaters = [];
    this.floatStacks.clear();
    this.shots = [];
    if (this.fx && !this.fx.destroyed) {
      for (const child of [...this.fx.children]) {
        try { child.destroy(); } catch { /* already gone */ }
      }
    }
  }

  sync(active: ActiveMonsterView[], player: PlayerView, allies: PlayerView[] = []): void {
    if (!this.alive()) return;
    try {
      this.syncPlayer(player);
    } catch (error) {
      console.error('combat player', error);
    }
    try {
      this.syncAllies(allies);
    } catch (error) {
      console.error('combat allies', error);
    }
    // Enquanto o personagem anda até a próxima parada, a wave nova espera para entrar.
    if (this.camera) return;
    const pack = active ?? [];
    const seen = new Set(pack.map((monster) => monster.uid));
    if (pack.length > 0) {
      for (const [uid, entry] of this.sprites) {
        if (seen.has(uid)) continue;
        try { entry.root.destroy({ children: true }); } catch { /* already gone */ }
        this.sprites.delete(uid);
      }
    } else {
      // Between waves: remove corpses instead of leaving faded ghosts that look
      // like broken/invisible monsters (especially after switching characters).
      for (const [uid, entry] of [...this.sprites.entries()]) {
        try { entry.root.destroy({ children: true }); } catch { /* already gone */ }
        this.sprites.delete(uid);
      }
    }
    const { x: px, y: py } = this.alvoDosMonstros();
    const occupied = this.occupiedTiles();
    const ring = this.anelDeLuta();
    pack.forEach((monster, index) => {
      try {
        const existing = this.sprites.get(monster.uid);
        const stand = ring[index % ring.length] ?? ring[0]!;
        if (!existing) {
          const spot = spawnTile(index, occupied, px, py);
          occupied.add(`${spot.x},${spot.y}`);
          const created = this.spawnCreature(monster, spot.x, spot.y);
          if (created) {
            created.root.visible = true;
            created.root.alpha = 1;
            created.sprite.visible = true;
            created.standX = stand.x;
            created.standY = stand.y;
            this.face(created, px - spot.x, py - spot.y, false);
            this.sprites.set(monster.uid, created);
            this.layoutHud(created, monster.health / Math.max(1, monster.maxHealth), undefined, index === 0);
          }
          return;
        }
        existing.root.visible = true;
        existing.root.alpha = 1;
        existing.sprite.visible = true;
        existing.lastHealth = monster.health;
        existing.standX = stand.x;
        existing.standY = stand.y;
        this.layoutHud(existing, monster.health / Math.max(1, monster.maxHealth), undefined, index === 0);
      } catch (error) {
        console.error('combat monster', monster.monsterId, error);
      }
    });
  }

  destroy(): void {
    this.dead = true;
    this.camera = null;
    this.letreiro = null;
    this.clearMonsterSprites();
    for (const entry of this.allies.values()) {
      try { entry.root.destroy({ children: true }); } catch { /* already gone */ }
    }
    this.allies.clear();
    try { this.player?.root.destroy({ children: true }); } catch { /* already gone */ }
    this.player = null;
    try { this.floor?.destroy({ children: true }); } catch { /* already gone */ }
    this.floor = null;
    try { this.deco?.destroy({ children: true }); } catch { /* already gone */ }
    this.deco = null;
    try { this.fx?.destroy({ children: true }); } catch { /* already gone */ }
    this.fx = null;
    this.shots = [];
    this.actors = null;
    this.world = null;
    this.creatures = null;
    this.outfits = null;
    this.tiles = null;
    this.effects = null;
    this.missiles = null;
    try { this.app ? this.disposeApp(this.app) : undefined; } catch { /* already gone */ }
    this.app = null;
    this.host = null;
    this.mounting = null;
  }

  private clearMonsterSprites(): void {
    for (const entry of this.sprites.values()) {
      try { entry.root.destroy({ children: true }); } catch { /* already gone */ }
    }
    this.sprites.clear();
  }

  private paintFloor(huntId: string): void {
    if (!this.world || this.dead) return;
    this.floor?.destroy({ children: true });
    this.deco?.destroy({ children: true });
    const floor = new Container();
    const deco = new Container();
    if (this.tiles && huntId) {
      if (!paintHuntRegion(floor, this.tiles, huntId)) paintHuntScene(floor, this.tiles, huntId);
      // Decoração da casa fica presa à tela, não ao chão que a câmera move.
      if (this.decorations.length) paintDecorations(deco, this.tiles, this.decorations);
    } else {
      floor.addChild(drawCave());
    }
    this.camera = null;
    this.world.addChildAt(floor, 0);
    this.world.addChildAt(deco, 1);
    this.floor = floor;
    this.deco = deco;
    const [cx, cy] = paradasDaHunt(huntId)[this.parada] ?? [0, 0];
    this.moverChao(cx, cy);
  }

  /** Posição da câmera em SQMs a partir do centro da região. */
  private moverChao(cx: number, cy: number): void {
    if (!this.floor || this.floor.destroyed) return;
    this.floor.x = Math.round(-cx * TILE);
    this.floor.y = Math.round(-cy * TILE);
  }

  /** Chamado a cada mudança de wave. A primeira só posiciona, sem animar. */
  setWave(wave: number, boss = false): void {
    if (!wave || wave === this.ondaAtual) return;
    const primeira = this.ondaAtual === 0;
    this.ondaAtual = wave;
    const paradas = paradasDaHunt(this.huntId);
    const proxima = (wave - 1) % paradas.length;
    if (!this.alive() || !this.floor || primeira) {
      this.parada = proxima;
      const [cx, cy] = paradas[proxima] ?? [0, 0];
      this.camera = null;
      this.moverChao(cx, cy);
      return;
    }
    this.mostrarLetreiro(boss ? 'BOSS' : `WAVE ${wave}`, boss);
    if (paradas.length < 2 || proxima === this.parada) return;
    const de = paradas[this.parada] ?? [0, 0];
    const para = paradas[proxima] ?? [0, 0];
    this.parada = proxima;
    const passos = Math.max(1, chebyshev(de[0], de[1], para[0], para[1]));
    // Os monstros que sobraram da wave anterior ficam para trás.
    this.clearMonsterSprites();
    this.camera = { de, para, t: 0, dur: passos * PLAYER_STEP_MS };
    if (this.player) {
      this.placeAt(this.player, PLAYER_TILE.x, PLAYER_TILE.y);
      this.face(this.player, para[0] - de[0], para[1] - de[1], true, true);
    }
  }

  private tickCamera(delta: number): void {
    const cam = this.camera;
    if (!cam) return;
    // "Reduzir movimento": a câmera vai direto ao destino, sem atravessar a tela.
    cam.t = menosMovimento() ? cam.dur : Math.min(cam.dur, cam.t + delta);
    const k = cam.t / cam.dur; // passo constante, como andar
    this.moverChao(cam.de[0] + (cam.para[0] - cam.de[0]) * k, cam.de[1] + (cam.para[1] - cam.de[1]) * k);
    if (cam.t < cam.dur) return;
    this.camera = null;
    if (this.player && !this.player.root.destroyed) this.face(this.player, 0, 1, false, true);
  }

  private mostrarLetreiro(texto: string, boss: boolean): void {
    if (!this.fx || this.fx.destroyed) return;
    if (this.letreiro) {
      try { this.letreiro.text.destroy(); } catch { /* already gone */ }
      this.letreiro = null;
    }
    const text = new Text({
      text: texto,
      style: {
        fill: boss ? 0xff4040 : 0xffe066,
        fontFamily: 'Verdana, Geneva, Tahoma, sans-serif',
        fontSize: 22,
        fontWeight: 'bold',
        stroke: { color: 0x000000, width: 5, join: 'round' },
        letterSpacing: 2,
        padding: 6,
      },
    });
    text.anchor.set(0.5);
    text.x = (COLS * TILE) / 2;
    text.y = TILE * 2.2;
    text.zIndex = 100000;
    this.fx.addChild(text);
    this.letreiro = { text, life: 1900, maxLife: 1900 };
  }

  private tickLetreiro(delta: number): void {
    const l = this.letreiro;
    if (!l) return;
    l.life -= delta;
    const k = 1 - l.life / l.maxLife;
    l.text.alpha = k < 0.15 ? k / 0.15 : k > 0.7 ? Math.max(0, (1 - k) / 0.3) : 1;
    l.text.scale.set(menosMovimento() ? 1 : 1 + 0.08 * Math.min(1, k * 4));
    if (l.life <= 0) {
      try { l.text.destroy(); } catch { /* already gone */ }
      this.letreiro = null;
    }
  }

  setDecorations(unlocked: string[]): void {
    if (!this.alive()) return;
    const ids = unlocked ?? [];
    const next = [...ids].sort().join(',');
    if (next === this.decorations.slice().sort().join(',')) return;
    this.decorations = ids.slice();
    if (this.world && this.huntId) this.paintFloor(this.huntId);
  }

  private syncAllies(allies: PlayerView[]): void {
    const keep = new Set(allies.map((ally) => ally.name));
    for (const [name, entry] of this.allies) {
      if (keep.has(name)) continue;
      entry.root.destroy({ children: true });
      this.allies.delete(name);
    }
    const spots: Array<[number, number]> = [[4, 6], [8, 6], [5, 7], [7, 7]];
    // Cyberidle: o tank (Street Samurai) fica colado no líder, na frente da luta; é ele que
    // os monstros cercam (alvoDosMonstros). Os outros ocupam os lugares de sempre.
    const livres = [...spots];
    let temTanque = false;
    allies.slice(0, spots.length).forEach((ally) => {
      const existing = this.allies.get(ally.name);
      const tanque = !temTanque && ehTanque(ally.vocationId);
      if (tanque) temTanque = true;
      const [x, y] = tanque ? LUGAR_TANQUE : livres.shift()!;
      if (!existing) {
        const look = ally.appearance?.outfit || VOCATION_LOOK[ally.vocationId] || 128;
        const created = this.spawnLook(
          this.outfits ?? this.creatures,
          look,
          x,
          y,
          DIRECTION_SOUTH,
          ally.name,
          { appearance: ally.appearance, stepMs: PLAYER_STEP_MS, fill: 0x60c8ff, gerado: jogadorGerado(ally.vocationId, ally.appearance) },
        );
        if (created) {
          created.stationary = true;
          this.allies.set(ally.name, created);
          void this.drawMount(created, ally.appearance);
        }
        return;
      }
      this.placeAt(existing, x, y);
      existing.appearance = ally.appearance;
      // Cyberidle: cor do Visual trocada -> redesenha o companheiro.
      const gerado = jogadorGerado(ally.vocationId, ally.appearance);
      if (existing.gerado?.jogador?.corNeon !== gerado?.jogador?.corNeon) {
        existing.gerado = gerado;
        this.face(existing, 0, 1, false, true);
      }
      this.layoutHud(existing, ally.health / Math.max(1, ally.maxHealth));
      void this.drawMount(existing, ally.appearance);
    });
  }

  private syncPlayer(player: PlayerView): void {
    if (!this.player) {
      const look = player.appearance?.outfit || VOCATION_LOOK[player.vocationId] || 128;
      const created = this.spawnLook(
        this.outfits ?? this.creatures,
        look,
        PLAYER_TILE.x,
        PLAYER_TILE.y,
        DIRECTION_SOUTH,
        player.name,
        {
          appearance: player.appearance,
          vitals: true,
          health: player.health,
          stepMs: PLAYER_STEP_MS,
          gerado: jogadorGerado(player.vocationId, player.appearance),
        },
      ) ?? this.spawnLook(
        this.creatures,
        look,
        PLAYER_TILE.x,
        PLAYER_TILE.y,
        DIRECTION_SOUTH,
        player.name,
        { vitals: true, health: player.health, stepMs: PLAYER_STEP_MS, gerado: jogadorGerado(player.vocationId, player.appearance) },
      );
      if (created) this.player = created;
    }
    if (!this.player) return;
    this.player.lastHealth = player.health;
    this.player.appearance = player.appearance;
    const look = player.appearance?.outfit || VOCATION_LOOK[player.vocationId] || 128;
    const poseKey = appearancePoseKey(player.appearance);
    const outfitAtlas = this.outfits ?? this.creatures;
    if (outfitAtlas && (look !== this.player.lookType || poseKey !== this.player.appearanceKey)) {
      this.player.lookType = look;
      this.player.gerado = jogadorGerado(player.vocationId, player.appearance);
      this.player.atlas = outfitAtlas;
      this.player.appearanceKey = poseKey;
      try {
        this.face(this.player, 0, 1, false, true);
      } catch {
        // keep last pose
      }
    }
    // Mount can change without outfit pose — always reconcile.
    if ((player.appearance?.mount ?? 0) !== (this.player.mountId ?? 0)) {
      // force redraw path in drawMount
      if (this.player.mountSprite) {
        try { this.player.mountSprite.destroy(); } catch { /* gone */ }
        this.player.mountSprite = undefined;
      }
      this.player.mountId = -1;
    }
    try {
      this.layoutHud(
        this.player,
        player.health / Math.max(1, player.maxHealth),
        player.mana / Math.max(1, player.maxMana),
      );
      this.drawAura(this.player, player.appearance);
      void this.drawMount(this.player, player.appearance);
    } catch (error) {
      console.error('combat player hud', error);
    }
  }

  private drawAura(entry: SpriteEntry, appearance?: PlayerView['appearance']): void {
    if (!entry.aura) {
      entry.aura = new Graphics();
      entry.root.addChildAt(entry.aura, 0);
    }
    entry.aura.clear();
    if (appearance?.aura === 1) {
      entry.aura.ellipse(0, -6, 16, 8);
      entry.aura.fill({ color: 0xe8c547, alpha: 0.35 });
    } else if (appearance?.aura === 2) {
      entry.aura.ellipse(0, -6, 16, 8);
      entry.aura.fill({ color: 0xe05050, alpha: 0.35 });
    }
  }

  private mountTextures(clientid: number, direction: number, moving: boolean): Texture[] {
    const atlas = this.mounts;
    if (!atlas) return [];
    const primary = moving ? GROUP_MOVING : GROUP_IDLE;
    const secondary = moving ? GROUP_IDLE : GROUP_MOVING;
    const dirs = [direction, DIRECTION_SOUTH, DIRECTION_WEST];
    for (const dir of dirs) {
      const posed = atlas.frames(clientid, { group: primary, direction: dir });
      if (posed.textures.length) return posed.textures;
      const walk = atlas.frames(clientid, { group: secondary, direction: dir });
      if (walk.textures.length) return walk.textures;
    }
    return atlas.frames(clientid, { direction: DIRECTION_SOUTH }).textures;
  }

  private syncMountPose(entry: SpriteEntry): void {
    const mountSprite = entry.mountSprite;
    if (!mountSprite || mountSprite.destroyed) return;
    const mountId = entry.appearance?.mount ?? 0;
    if (mountId <= 0) return;
    const clientid = mountsByServerId.get(mountId)?.clientid ?? 0;
    if (clientid <= 0) return;
    try {
      const textures = this.mountTextures(clientid, entry.direction, entry.moving);
      if (!textures.length || textures[0]?.destroyed) return;
      mountSprite.textures = textures;
      mountSprite.scale.x = entry.scaleX;
      mountSprite.animationSpeed = entry.moving ? 0.14 : 0.08;
      mountSprite.play();
    } catch {
      // Keep last mount pose if direction is missing from the atlas.
    }
  }

  private drawMount(entry: SpriteEntry, appearance?: PlayerView['appearance']): void {
    // Personagem gerado (ciborgue) não monta (as montarias ainda são arte original).
    const mountId = entry.gerado ? 0 : appearance?.mount ?? 0;
    if (mountId <= 0) {
      if (entry.mountSprite) {
        try { entry.mountSprite.destroy(); } catch { /* gone */ }
        entry.mountSprite = undefined;
      }
      entry.mountId = 0;
      entry.sprite.y = 0;
      entry.sprite.x = 0;
      this.alignEntrySprites(entry);
      try { this.face(entry, 0, 0, entry.moving, true); } catch { /* keep pose */ }
      return;
    }

    const clientid = mountsByServerId.get(mountId)?.clientid ?? 0;
    if (clientid <= 0 || !this.mounts) {
      entry.mountId = 0;
      this.alignEntrySprites(entry);
      return;
    }

    const needsRebuild = entry.mountId !== mountId || !entry.mountSprite || entry.mountSprite.destroyed;
    entry.mountId = mountId;

    if (needsRebuild) {
      if (entry.mountSprite) {
        try { entry.mountSprite.destroy(); } catch { /* gone */ }
      }
      const textures = this.mountTextures(clientid, entry.direction, entry.moving);
      if (!textures.length) {
        entry.mountId = 0;
        return;
      }
      const sprite = new AnimatedSprite(textures);
      sprite.anchor.set(0.5, 1);
      sprite.scale.x = entry.scaleX;
      sprite.animationSpeed = entry.moving ? 0.14 : 0.08;
      sprite.play();
      const insertAt = entry.aura && entry.root.children.includes(entry.aura) ? 1 : 0;
      entry.root.addChildAt(sprite, Math.min(insertAt, entry.root.children.length));
      entry.mountSprite = sprite;
    }

    this.syncMountPose(entry);
    this.alignEntrySprites(entry);
    try { this.face(entry, 0, 0, entry.moving, true); } catch { /* keep pose */ }
  }

  play(events: SimEvent[]): void {
    if (!this.alive()) return;
    for (const event of events) {
      try {
        this.playOne(event);
      } catch (error) {
        console.error('combat event', event.type, error);
      }
    }
  }

  private playOne(event: SimEvent): void {
    if (event.type === 'loot') {
      const name = itemsById.get(event.itemId ?? 0)?.name ?? 'loot';
      const count = event.count && event.count > 1 ? ` x${event.count}` : '';
      this.floatFree(6.5 * TILE, 4 * TILE, `${name}${count}`, 0xe8c547);
    } else if (event.type === 'heal' || event.type === 'potion') {
      const autor = this.quem(event);
      if (event.words && autor) {
        this.floatFree(autor.root.x, autor.root.y - 22, event.words, event.aliado ? 0x7af5ff : 0xe07030, 9);
      }
      if (this.player && (event.amount ?? 0) > 0) this.float(this.player, event.amount ?? 0, 0x6ecf7a, '+');
    } else if (event.type === 'level_up') {
      if (this.player) this.floatFree(this.player.root.x, this.player.root.y - 40, `Level ${event.level}!`, 0xe8c547, 11);
    } else if (event.type === 'player_attack') {
      const autor = this.quem(event);
      if (event.words && autor) {
        this.floatFree(autor.root.x, autor.root.y - 22, event.words, event.aliado ? 0x7af5ff : 0xe07030, 9);
      }
      // Companheiro: só o golpe/projétil saindo dele (sem área do caster).
      if (event.aliado) {
        this.playStrike(event);
        return;
      }
      // Caster-centered area spells: paint SQM tiles once, not on each target sprite.
      if (event.area && event.words) {
        this.playCasterArea(
          event.areaShape as CombatAreaId | undefined,
          event.effect,
          event.areaDirection,
        );
        return;
      }
      // Crystal ammo AoE (burst 3×3 / diamond / storm): missile first, then
      // paint the area centered on where the arrow hits the creature.
      if (event.area && event.areaShape) {
        const paintSplash = () => this.playImpactSplash(event);
        this.showHit(event);
        if (event.shoot) {
          const launched = this.launchEventShot(event, paintSplash);
          if (!launched) paintSplash();
        } else {
          paintSplash();
        }
        return;
      }
      this.playStrike(event);
      return;
    } else if (event.type === 'monster_attack') {
      if (event.dodged && this.player) {
        this.floatFree(this.player.root.x, this.player.root.y - 28, 'DODGE', 0x7ec8e3, 9);
        this.playBursts(event);
        return;
      }
      this.playStrike(event);
      return;
    } else if (event.type === 'condition' && this.player) {
      const amount = event.amount ?? 0;
      if (amount > 0) this.float(this.player, amount, damageTint(event.damageType), '-', 11);
    } else if (event.type === 'buff') {
      if (event.words && this.player) {
        this.floatFree(this.player.root.x, this.player.root.y - 22, event.words, 0x6ecf7a, 9);
      }
    } else if (event.type === 'combo' && this.player) {
      this.floatFree(this.player.root.x, this.player.root.y - 48, `COMBO x${event.combo}`, 0xf0e6c8, 10);
    } else if (event.type === 'monster_spawn' && event.uid !== undefined && event.monsterId) {
      if (!this.sprites.has(event.uid)) {
        const { x: px, y: py } = this.alvoDosMonstros();
        const occupied = this.occupiedTiles();
        const spot = spawnTile(this.sprites.size, occupied, px, py);
        occupied.add(`${spot.x},${spot.y}`);
        const created = this.spawnCreature(
          { uid: event.uid, monsterId: event.monsterId, health: 1, maxHealth: 1 },
          spot.x,
          spot.y,
        );
        if (created) {
          created.root.visible = true;
          created.sprite.visible = true;
          const ring = this.anelDeLuta();
          const stand = ring[this.sprites.size % ring.length] ?? ring[0]!;
          created.standX = stand.x;
          created.standY = stand.y;
          this.sprites.set(event.uid, created);
        }
      }
    } else if (event.type === 'monster_death') {
      const dead = event.uid !== undefined ? this.sprites.get(event.uid) : undefined;
      if (dead) this.playEffect(dead.root.x, dead.root.y - TILE / 2, 3);
    }
    this.playBursts(event);
  }

  private playStrike(event: SimEvent): void {
    // Always show the number immediately. Deferred missile callbacks used to
    // swallow hits when the projectile sprite was destroyed mid-flight (hunt
    // resync, Strict Mode bounce, missing atlas frame) — combat looked frozen.
    this.showHit(event);
    if (isCustomMeleeSwing(event)) {
      void this.playWeaponAttack(event);
    } else if (event.shoot) {
      try {
        this.launchEventShot(event);
      } catch (error) {
        console.error('combat shot', error);
      }
    }
    // Melee uses hit bursts only — no red bar spanning attacker→target.
  }

  private async playWeaponAttack(event: SimEvent): Promise<void> {
    if (!this.alive() || !this.fx || event.type !== 'player_attack' || !event.attackEffect) return;
    const target = this.resolveMonster(event.uid);
    if (!target) return;
    try {
      const [textures, speed] = await Promise.all([
        loadAttackFrames(event.attackEffect),
        attackAnimationSpeed(),
      ]);
      if (!this.alive() || !this.fx || textures.length === 0 || textures[0]?.destroyed) return;

      const sprite = new AnimatedSprite(textures);
      // Crystal 15.x: directional melee swing on the target (CreatureMark), not a tile CONST_ME.
      sprite.anchor.set(0.5, 0.78);
      sprite.loop = false;
      sprite.animationSpeed = speed;
      sprite.x = target.root.x;
      sprite.y = target.root.y - TILE * 0.42;

      const player = this.quem(event);
      if (player) {
        const facing = faceOf(target.tileX - player.tileX, target.tileY - player.tileY);
        sprite.scale.x = facing.scaleX;
        sprite.scale.y = facing.direction === DIRECTION_NORTH ? -1 : 1;
      }

      sprite.onComplete = () => {
        try { sprite.destroy(); } catch { /* gone */ }
      };
      sprite.play();
      this.fx.addChild(sprite);
    } catch (error) {
      console.error('weapon attack fx', event.attackEffect, error);
    }
  }

  private showHit(event: SimEvent): void {
    if (event.type === 'player_attack') {
      const target = this.resolveMonster(event.uid);
      const amount = event.amount ?? 0;
      if (target && amount > 0) {
        this.floatDamage(
          target,
          amount,
          outgoingDamageTint(event.damageType, event.critical),
          event.critical ? 'crit' : 'out',
        );
      } else if (target && event.missed) {
        this.floatLabel(target.root.x, target.root.y - 30, 'MISS', 0xb0b0b0, 'out');
      } else if (target && event.blocked) {
        this.floatLabel(target.root.x, target.root.y - 30, '0', 0xb0b0b0, 'out');
      } else if (!target && amount > 0) {
        // Sprite not ready yet — still show the number near the player.
        const anchor = this.player;
        if (anchor) {
          this.floatLabel(
            anchor.root.x + 18,
            anchor.root.y - 36,
            String(Math.max(1, Math.round(amount))),
            outgoingDamageTint(event.damageType, event.critical),
            'out',
          );
        }
      }
      if (event.critical && target) {
        this.floatLabel(target.root.x + 10, target.root.y - 40, 'CRIT', 0xfff06a, 'tag');
      }
      if (event.fatal && target) {
        this.floatLabel(target.root.x - 10, target.root.y - 42, 'FATAL', 0xffe066, 'tag');
      }
      if (event.leech && this.player) {
        this.floatDamage(this.player, event.leech, 0x66ff66, 'heal');
      }
    } else if (event.type === 'monster_attack' && this.player) {
      const alvo = this.quem(event) ?? this.player;
      const amount = event.amount ?? 0;
      if (amount > 0) {
        this.floatDamage(alvo, amount, damageTint(event.damageType), 'in');
      } else if (event.blocked) {
        this.floatLabel(alvo.root.x, alvo.root.y - 30, '0', 0xb0b0b0, 'in');
      }
    } else if (event.type === 'condition' && this.player) {
      const amount = event.amount ?? 0;
      if (amount > 0) this.floatDamage(this.player, amount, damageTint(event.damageType), 'in');
    }
    this.playBursts(event);
  }

  /**
   * Cyberidle: de quem é o evento na cena - o companheiro de party que atacou/curou (ou o
   * tank que levou o golpe), quando o evento traz `aliado`; senão, o personagem principal.
   */
  private quem(event: SimEvent): SpriteEntry | null {
    if (event.aliado) {
      const aliado = this.allies.get(event.aliado);
      if (aliado && !aliado.root.destroyed) return aliado;
    }
    return this.player;
  }

  private resolveMonster(uid: number | undefined): SpriteEntry | undefined {
    if (uid === undefined) return undefined;
    return this.sprites.get(uid);
  }

  private playBursts(event: SimEvent): void {
    for (const burst of burstsFor(event)) {
      const entry = burst.on === 'player'
        ? this.quem(event)
        : event.uid !== undefined ? this.sprites.get(event.uid) : undefined;
      if (entry) this.playEffect(entry.root.x, entry.root.y - TILE / 2, burst.id);
    }
  }

  /** Paint caster-centered Crystal areas (waves, beams, ultimates, exori). */
  private playCasterArea(
    shape: CombatAreaId | undefined,
    effectName?: string,
    direction?: number,
  ): void {
    if (!this.player) return;
    const effectId = magicEffectId(effectName) ?? 10; // HITAREA
    const area = shape ?? 'square1';
    const cx = this.player.tileX;
    const cy = this.player.tileY;
    for (const [dx, dy] of combatAreaOffsets(area, direction ?? DIRECTION_SOUTH)) {
      this.playEffect((cx + dx) * TILE + TILE / 2, (cy + dy) * TILE + TILE / 2, effectId);
    }
  }

  /** @deprecated use playCasterArea — kept for any callers expecting the old 8-ring. */
  private playAreaEffect(effectName?: string): void {
    this.playCasterArea('square1', effectName);
  }

  /** Paint Crystal createCombatArea centered on the creature the arrow hit. */
  private playImpactSplash(event: SimEvent): void {
    const shape = event.areaShape as AmmoAreaShape | undefined;
    if (!shape) return;
    const focus = event.uid !== undefined ? this.sprites.get(event.uid) : undefined;
    if (!focus || focus.root.destroyed) return;
    const effectId = magicEffectId(event.effect) ?? 5; // EXPLOSIONAREA
    // Center on the creature (same height as hit bursts), then ±1 SQM around.
    const ox = focus.root.x;
    const oy = focus.root.y - TILE / 2;
    for (const [dx, dy] of ammoAreaOffsets(shape)) {
      this.playEffect(ox + dx * TILE, oy + dy * TILE, effectId);
    }
  }

  private playEffect(x: number, y: number, effectId: number): void {
    if (!this.fx || this.fx.destroyed) return;
    try {
      const frames = this.effects?.frames(effectId);
      const textures = frames?.textures.length
        ? frames.textures
        : this.effects?.icon(effectId)
          ? [this.effects.icon(effectId)!]
          : [];
      if (textures.length) {
        const sprite = new AnimatedSprite(textures);
        sprite.anchor.set(0.5, 0.5);
        sprite.x = x;
        sprite.y = y;
        sprite.loop = false;
        sprite.animationSpeed = textures.length > 1 ? 0.35 : 0.05;
        sprite.onComplete = () => {
          if (!sprite.destroyed) sprite.destroy();
        };
        this.fx.addChild(sprite);
        sprite.gotoAndPlay(0);
        if (textures.length <= 1) {
          window.setTimeout(() => {
            if (!sprite.destroyed) sprite.destroy();
          }, 180);
        }
        return;
      }
      const flash = new Graphics();
      flash.rect(-8, -8, 16, 16);
      flash.fill({ color: 0xff4a3a, alpha: 0.75 });
      flash.x = x;
      flash.y = y;
      this.fx.addChild(flash);
      window.setTimeout(() => {
        if (!flash.destroyed) flash.destroy();
      }, 180);
    } catch (error) {
      console.error('combat effect', error);
    }
  }

  private launchEventShot(event: SimEvent, onHit?: () => void): boolean {
    const quem = this.quem(event);
    if (!event.shoot || !quem) return false;
    const monster = event.uid !== undefined ? this.sprites.get(event.uid) : undefined;
    if (!monster) return false;
    if (event.type === 'player_attack') {
      this.launchShot(quem, monster, event.shoot, onHit);
      return true;
    }
    if (event.type === 'monster_attack') {
      this.launchShot(monster, quem, event.shoot, onHit);
      return true;
    }
    return false;
  }

  private launchShot(from: SpriteEntry, to: SpriteEntry, shoot: string, onHit?: () => void): void {
    if (!this.fx || this.fx.destroyed) {
      onHit?.();
      return;
    }
    const x0 = from.root.x;
    const y0 = from.root.y - TILE / 2;
    const x1 = to.root.x;
    const y1 = to.root.y - TILE / 2;
    const id = shootEffectId(shoot);
    try {
      const aim = missileAim(x1 - x0, y1 - y0);
      const frames = id && this.missiles
        ? this.missiles.frames(id, { direction: aim.direction, addon: aim.addon })
        : { textures: [] as never[] };
      const texture = frames.textures[0] ?? (id && this.missiles ? this.missiles.icon(id) : null);
      if (texture) {
        const sprite = new Sprite(texture);
        sprite.anchor.set(0.5, 0.5);
        sprite.x = x0;
        sprite.y = y0;
        this.fx.addChild(sprite);
        this.shots.push({ sprite, life: 0, duration: 280, x0, y0, x1, y1, onHit });
        return;
      }
      // Missing missile atlas: skip the ugly gold bar fallback.
      onHit?.();
    } catch (error) {
      console.error('combat shot', error);
      onHit?.();
    }
  }

  private tickShots(delta: number): void {
    this.shots = this.shots.filter((shot) => {
      if (shot.sprite.destroyed) {
        try { shot.onHit?.(); } catch (error) { console.error('combat hit', error); }
        return false;
      }
      shot.life += delta;
      const t = Math.min(1, shot.life / shot.duration);
      shot.sprite.x = shot.x0 + (shot.x1 - shot.x0) * t;
      shot.sprite.y = shot.y0 + (shot.y1 - shot.y0) * t;
      if (t < 1) return true;
      shot.sprite.destroy();
      try { shot.onHit?.(); } catch (error) { console.error('combat hit', error); }
      return false;
    });
  }

  private spawnCreature(monster: ActiveMonsterView, tx: number, ty: number): SpriteEntry | null {
    const def = monstersById.get(monster.monsterId);
    const look = def?.outfit?.lookType ?? def?.lookType ?? 0;
    const name = def?.name ?? monster.monsterId;
    const appearance = creatureRecolorAppearance(this.creatures, look, def?.outfit);
    const classe = (def as { bestiary?: { class?: string } | null } | undefined)?.bestiary?.class;
    return this.spawnLook(this.creatures, look, tx, ty, DIRECTION_SOUTH, name, {
      health: monster.health,
      stepMs: MONSTER_STEP_MS,
      appearance,
      gerado: { monstro: { id: monster.monsterId, classe, grande: Boolean(def?.isBoss) } },
    });
  }

  private spawnLook(
    atlas: Atlas | null,
    lookType: number,
    tx: number,
    ty: number,
    direction: number,
    name: string,
    options: {
      appearance?: PlayerView['appearance'];
      vitals?: boolean;
      health?: number;
      stepMs?: number;
      fill?: number;
      gerado?: SpriteEntry['gerado'];
    } = {},
  ): SpriteEntry | null {
    const actors = this.actors;
    if (!actors || actors.destroyed) return null;
    let recoloured: Texture[] = [];
    if (options.gerado) {
      recoloured = options.gerado.monstro
        ? quadrosMonstro(options.gerado.monstro, direction, true)
        : options.gerado.jogador ? quadrosJogador(options.gerado.jogador, direction, true) : [];
    } else try {
      const mounted = (options.appearance?.mount ?? 0) > 0;
      recoloured = atlas && options.appearance
        ? recoloredFrames(atlas, lookType, options.appearance, direction, GROUP_MOVING, { mounted })
        : [];
    } catch {
      recoloured = [];
    }
    const moving = atlas && lookType ? atlas.frames(lookType, { group: GROUP_MOVING, direction }) : { textures: [] as Texture[] };
    const frames = moving.textures.length
      ? moving
      : atlas && lookType
        ? atlas.frames(lookType, { direction })
        : { textures: [] as Texture[] };
    const textures = recoloured.length
      ? recoloured
      : frames.textures.length
        ? frames.textures
        : atlas && lookType && atlas.icon(lookType)
          ? [atlas.icon(lookType)!]
          : [placeholderTexture(options.vitals ? 0x3d8f4a : 0xb43c3c)];

    let sprite: AnimatedSprite;
    try {
      sprite = new AnimatedSprite(textures);
      sprite.anchor.set(0.5, 1);
      sprite.animationSpeed = 0.12;
      sprite.play();
    } catch {
      sprite = new AnimatedSprite([placeholderTexture(options.vitals ? 0x3d8f4a : 0xb43c3c)]);
      sprite.anchor.set(0.5, 1);
    }

    const label = new Text({
      text: name,
      style: { ...NAME_STYLE, fill: options.fill ?? NAME_GREEN },
      resolution: 2,
    });
    label.anchor.set(0.5, 1);
    label.roundPixels = true;

    const bar = new Graphics();
    const root = new Container();
    root.x = tx * TILE + TILE / 2;
    root.y = ty * TILE + TILE;
    root.addChild(sprite);
    root.addChild(label);
    root.addChild(bar);

    const entry: SpriteEntry = {
      root,
      sprite,
      label,
      bar,
      gerado: options.gerado,
      lastHealth: options.health ?? 1,
      vitals: Boolean(options.vitals),
      tileX: tx,
      tileY: ty,
      fromX: tx,
      fromY: ty,
      destX: tx,
      destY: ty,
      walkLeft: 0,
      stepMs: options.stepMs ?? MONSTER_STEP_MS,
      lookType,
      atlas,
      appearance: options.appearance,
      appearanceKey: options.appearance
        ? [
            options.appearance.outfit ?? lookType,
            options.appearance.head,
            options.appearance.body,
            options.appearance.legs,
            options.appearance.feet,
            options.appearance.addons ?? 0,
            options.appearance.mount ?? 0,
          ].join(':')
        : undefined,
      direction,
      scaleX: 1,
      moving: false,
    };
    this.placeAt(entry, tx, ty);
    actors.addChild(root);
    try {
      this.layoutHud(entry, 1);
      this.face(entry, 0, 1, false);
    } catch {
      // Pose/HUD can fail on a missing look; the body is still on the floor.
    }
    return entry;
  }

  private placeAt(entry: SpriteEntry, x: number, y: number): void {
    entry.tileX = x;
    entry.tileY = y;
    entry.fromX = x;
    entry.fromY = y;
    entry.destX = x;
    entry.destY = y;
    entry.walkLeft = 0;
    entry.root.x = x * TILE + TILE / 2;
    entry.root.y = y * TILE + TILE;
    this.alignEntrySprites(entry);
    this.updateDepth(entry);
  }

  /** Center outfit/creature art on the SQM (Tibia sitOnTile — scenes.ts). */
  private alignEntrySprites(entry: SpriteEntry): void {
    sitSpriteOnTile(entry.sprite, entry.scaleX);
    if (entry.mountSprite) {
      sitSpriteOnTile(entry.mountSprite, entry.scaleX);
      entry.sprite.y = entry.mountSprite.y - Math.min(12, Math.floor(entry.mountSprite.texture.height * 0.22));
    }
  }

  /** Y-sort with player/allies drawn above monsters at the same feet row. */
  private updateDepth(entry: SpriteEntry): void {
    let bias = 0;
    if (entry.vitals) bias = 6;
    else if (entry.stationary) bias = 3;
    entry.root.zIndex = Math.round(entry.root.y * 10 + bias);
  }

  /**
   * Cyberidle: quem os monstros cercam. Com um tank na party (Street Samurai), é ele - no
   * combate é o tank que segura o dano (TANQUE_PARTE no sim); senão, o personagem.
   */
  private alvoDosMonstros(): { x: number; y: number } {
    for (const ally of this.allies.values()) {
      if (ehTanque(ally.gerado?.jogador?.vocationId)) return { x: ally.tileX, y: ally.tileY };
    }
    return { x: this.player?.tileX ?? PLAYER_TILE.x, y: this.player?.tileY ?? PLAYER_TILE.y };
  }

  /** Lugares em volta do alvo, sem os SQMs do personagem e dos aliados. */
  private anelDeLuta(): Array<{ x: number; y: number }> {
    const alvo = this.alvoDosMonstros();
    const gente = new Set<string>();
    if (this.player) gente.add(`${this.player.destX},${this.player.destY}`);
    for (const ally of this.allies.values()) gente.add(`${ally.destX},${ally.destY}`);
    const anel = meleeSurroundSpots(alvo.x, alvo.y).filter((spot) => !gente.has(`${spot.x},${spot.y}`));
    return anel.length ? anel : meleeSurroundSpots(alvo.x, alvo.y);
  }

  private occupiedTiles(ignore?: SpriteEntry): Set<string> {
    const blocked = new Set<string>();
    if (this.player && this.player !== ignore) {
      blocked.add(`${this.player.destX},${this.player.destY}`);
    }
    for (const entry of this.sprites.values()) {
      if (entry === ignore) continue;
      blocked.add(`${entry.destX},${entry.destY}`);
    }
    for (const entry of this.allies.values()) {
      if (entry === ignore) continue;
      blocked.add(`${entry.destX},${entry.destY}`);
    }
    return blocked;
  }

  private tickWalk(delta: number): void {
    if (!this.alive()) return;
    const player = this.player;
    if (player) this.advanceWalk(player, delta);
    for (const entry of this.sprites.values()) this.advanceWalk(entry, delta);

    if (this.camera) {
      this.sortActors();
      return;
    }
    if (player && player.walkLeft <= 0) {
      const target = this.closestMonster(player);
      if (target) this.chase(player, target.destX, target.destY);
    }
    if (player) {
      const { x: px, y: py } = this.alvoDosMonstros();
      const reserved = this.occupiedTiles();
      for (const [uid, entry] of this.sprites) {
        if (entry.walkLeft > 0 || entry.root.alpha < 1) continue;
        this.chaseMonster(entry, px, py, reserved, Number(uid) || 0);
      }
    }
    this.sortActors();
  }

  private advanceWalk(entry: SpriteEntry, delta: number): void {
    if (entry.walkLeft <= 0) return;
    entry.walkLeft = Math.max(0, entry.walkLeft - delta);
    const progress = 1 - entry.walkLeft / entry.stepMs;
    const x = entry.fromX + (entry.destX - entry.fromX) * progress;
    const y = entry.fromY + (entry.destY - entry.fromY) * progress;
    entry.root.x = x * TILE + TILE / 2;
    entry.root.y = y * TILE + TILE;
    this.updateDepth(entry);
    if (entry.walkLeft > 0) return;
    entry.tileX = entry.destX;
    entry.tileY = entry.destY;
    this.updateDepth(entry);
    // Keep facing the step we just finished (walk direction).
    this.face(entry, entry.destX - entry.fromX, entry.destY - entry.fromY, false);
  }

  /** Player closes on a monster tile (melee range). */
  private chase(entry: SpriteEntry, targetX: number, targetY: number): void {
    if (chebyshev(entry.tileX, entry.tileY, targetX, targetY) <= 1) {
      this.face(entry, targetX - entry.tileX, targetY - entry.tileY, false);
      return;
    }
    const next = stepToward(entry.tileX, entry.tileY, targetX, targetY, this.occupiedTiles(entry));
    if (!next) {
      this.face(entry, targetX - entry.tileX, targetY - entry.tileY, false);
      return;
    }
    this.beginStep(entry, next.x, next.y);
  }

  /**
   * Creature approach: prefer the sim AoE stand seat (burst 3×3 must match the
   * screen). Otherwise pick a free adjacent SQM and hold.
   */
  private chaseMonster(
    entry: SpriteEntry,
    targetX: number,
    targetY: number,
    reserved: Set<string>,
    salt: number,
  ): void {
    const goalX = entry.standX;
    const goalY = entry.standY;
    if (goalX !== undefined && goalY !== undefined) {
      if (entry.tileX === goalX && entry.tileY === goalY) {
        reserved.add(`${entry.tileX},${entry.tileY}`);
        this.face(entry, targetX - entry.tileX, targetY - entry.tileY, false);
        return;
      }
      const blocked = new Set(reserved);
      blocked.delete(`${entry.tileX},${entry.tileY}`);
      blocked.delete(`${entry.destX},${entry.destY}`);
      blocked.delete(`${goalX},${goalY}`);
      const next = stepToward(entry.tileX, entry.tileY, goalX, goalY, blocked);
      if (!next) {
        this.face(entry, targetX - entry.tileX, targetY - entry.tileY, false);
        return;
      }
      reserved.add(`${next.x},${next.y}`);
      this.beginStep(entry, next.x, next.y);
      return;
    }

    // Already in the melee ring — hold the SQM and look at the player.
    if (chebyshev(entry.tileX, entry.tileY, targetX, targetY) <= 1) {
      reserved.add(`${entry.tileX},${entry.tileY}`);
      this.face(entry, targetX - entry.tileX, targetY - entry.tileY, false);
      return;
    }

    // Own tile is occupied in `reserved`; ignore it so pathfinding can leave / re-claim.
    const open = new Set(reserved);
    open.delete(`${entry.tileX},${entry.tileY}`);
    open.delete(`${entry.destX},${entry.destY}`);

    const goal = surroundGoal(entry.tileX, entry.tileY, targetX, targetY, open, salt);
    if (!goal) {
      this.face(entry, targetX - entry.tileX, targetY - entry.tileY, false);
      return;
    }

    if (goal.x === entry.tileX && goal.y === entry.tileY) {
      reserved.add(`${entry.tileX},${entry.tileY}`);
      this.face(entry, targetX - entry.tileX, targetY - entry.tileY, false);
      return;
    }

    reserved.add(`${goal.x},${goal.y}`);
    const blocked = new Set(open);
    // May step onto the claimed goal.
    blocked.delete(`${goal.x},${goal.y}`);
    const next = stepToward(entry.tileX, entry.tileY, goal.x, goal.y, blocked);
    if (!next) {
      this.face(entry, targetX - entry.tileX, targetY - entry.tileY, false);
      return;
    }
    reserved.add(`${next.x},${next.y}`);
    this.beginStep(entry, next.x, next.y);
  }

  private beginStep(entry: SpriteEntry, x: number, y: number): void {
    entry.fromX = entry.tileX;
    entry.fromY = entry.tileY;
    entry.destX = x;
    entry.destY = y;
    entry.walkLeft = entry.stepMs;
    this.face(entry, x - entry.tileX, y - entry.tileY, true);
  }

  private closestMonster(player: SpriteEntry): SpriteEntry | null {
    let best: SpriteEntry | null = null;
    let bestDist = Infinity;
    for (const entry of this.sprites.values()) {
      if (entry.root.alpha < 1) continue;
      const dist = chebyshev(player.tileX, player.tileY, entry.destX, entry.destY);
      if (dist < bestDist) {
        best = entry;
        bestDist = dist;
      }
    }
    return best;
  }

  private face(entry: SpriteEntry, dx: number, dy: number, moving: boolean, force = false): void {
    if (entry.gerado?.jogador) {
      const ia = temArteIa(entry.gerado.jogador.vocationId);
      if (entry.iaVista !== ia) { entry.iaVista = ia; force = true; }
    } else if (entry.gerado?.monstro) {
      const ia = temArteIaMonstro(entry.gerado.monstro);
      if (entry.iaVista !== ia) { entry.iaVista = ia; force = true; }
    }
    const facing = faceOf(dx, dy);
    const same = facing.direction === entry.direction && facing.scaleX === entry.scaleX && entry.moving === moving;
    entry.direction = facing.direction;
    entry.scaleX = facing.scaleX;
    entry.moving = moving;
    // Desenho gerado (Cyberidle) é feito em 48 px; ESCALA_GERADO o deixa no porte dos originais.
    const escala = entry.gerado ? (entry.gerado.jogador ? escalaJogador(entry.gerado.jogador.vocationId) : undefined) ?? ESCALA_GERADO : 1;
    entry.sprite.label = entry.gerado ? 'gerado' : '';
    entry.sprite.scale.x = facing.scaleX * escala;
    entry.sprite.scale.y = escala;
    if (!force && same && entry.sprite.playing) {
      this.alignEntrySprites(entry);
      return;
    }
    try {
      const textures = this.poseTextures(entry, facing.direction, moving);
      if (!textures.length || textures[0]?.destroyed) {
        if (!entry.sprite.playing && entry.sprite.textures.length) entry.sprite.play();
        this.alignEntrySprites(entry);
        return;
      }
      entry.sprite.textures = textures;
      entry.sprite.animationSpeed = moving ? 0.14 : 0.08;
      entry.sprite.play();
      this.syncMountPose(entry);
      this.alignEntrySprites(entry);
    } catch {
      // Keep the last good pose if a looktype has no packed direction.
    }
  }

  private poseTextures(entry: SpriteEntry, direction: number, moving: boolean) {
    if (entry.gerado?.monstro) return quadrosMonstro(entry.gerado.monstro, direction, moving);
    if (entry.gerado?.jogador) return quadrosJogador(entry.gerado.jogador, direction, moving);
    const atlas = entry.atlas;
    if (!atlas || !entry.lookType) return [];
    const mounted = (entry.appearance?.mount ?? 0) > 0;
    const poseOpts = { mounted };
    // Many player outfits only pack idle (group 0); prefer it when moving frames are empty.
    const primary = moving ? GROUP_MOVING : GROUP_IDLE;
    const secondary = moving ? GROUP_IDLE : GROUP_MOVING;
    const dirs = [direction, DIRECTION_SOUTH, DIRECTION_WEST];
    for (const dir of dirs) {
      if (entry.appearance) {
        const frames = recoloredFrames(atlas, entry.lookType, entry.appearance, dir, primary, poseOpts);
        if (frames.length) return frames;
        const idle = recoloredFrames(atlas, entry.lookType, entry.appearance, dir, secondary, poseOpts);
        if (idle.length) return idle;
      } else {
        const posed = atlas.frames(entry.lookType, { group: primary, direction: dir });
        if (posed.textures.length) return posed.textures;
        const walk = atlas.frames(entry.lookType, { group: secondary, direction: dir });
        if (walk.textures.length) return walk.textures;
      }
    }
    return atlas.frames(entry.lookType, { direction: DIRECTION_SOUTH }).textures;
  }

  private sortActors(): void {
    if (!this.actors) return;
    if (this.player) this.updateDepth(this.player);
    for (const entry of this.sprites.values()) this.updateDepth(entry);
    for (const entry of this.allies.values()) this.updateDepth(entry);
  }

  /**
   * BaiakIdle plate: lime name + thick black outline, then a short HP bar
   * centered on the head (players and creatures share the same look).
   */
  private layoutHud(entry: SpriteEntry, hpRatio: number, _manaRatio?: number, targeted = false): void {
    // Desenho gerado: canvas 32 (48 nos grandes) sem cache de cabeça por quadro do atlas.
    const headY = entry.gerado
      ? -Math.round((entry.sprite.texture.height - 4) * Math.abs(entry.sprite.scale.y || ESCALA_GERADO))
      : visualHeadY(entry.sprite);
    const barTop = headY - BAR_TO_HEAD - BAR_HEIGHT;
    entry.label.y = barTop - NAME_TO_BAR;
    entry.label.anchor.set(0.5, 1);
    try {
      entry.label.style.fill = targeted ? NAME_RED : entry.vitals ? NAME_GREEN : nameColorFor(hpRatio);
      entry.label.style.stroke = { color: 0x000000, width: 3, join: 'round' };
    } catch {
      // Pixi fill styles can reject a raw number after a theme swap.
    }
    this.drawBar(entry.bar, hpRatio, barTop, vitalColor(hpRatio), BAR_EMPTY);
  }

  private drawBar(bar: Graphics, ratio: number, y: number, fill: number, empty: number): void {
    const x = -BAR_WIDTH / 2;
    const clamped = Math.max(0, Math.min(1, ratio));
    bar.clear();
    // Outer 1px black frame (BaiakIdle).
    bar.rect(x - 1, y - 1, BAR_WIDTH + 2, BAR_HEIGHT + 2);
    bar.fill(0x000000);
    // Empty track.
    bar.rect(x, y, BAR_WIDTH, BAR_HEIGHT);
    bar.fill(empty);
    // Vital fill — pixel-aligned so the green edge stays crisp when scaled.
    const fillW = Math.round(BAR_WIDTH * clamped);
    if (fillW > 0) {
      bar.rect(x, y, fillW, BAR_HEIGHT);
      bar.fill(fill);
    }
  }

  /**
   * Tibia Global animated text — compact (same scale as nameplates), white/red hits.
   * World is scaled ×2, so fontSize 10 ≈ 20px on screen.
   */
  private floatDamage(
    entry: SpriteEntry,
    amount: number,
    color: number,
    kind: 'out' | 'in' | 'heal' | 'crit',
  ): void {
    const shown = amount > 0 ? Math.max(1, Math.round(amount)) : 0;
    const prefix = kind === 'heal' ? '+' : '';
    const key = `${Math.round(entry.root.x)},${Math.round(entry.root.y)}`;
    const stack = this.floatStacks.get(key) ?? 0;
    this.floatStacks.set(key, stack + 1);
    window.setTimeout(() => {
      const next = (this.floatStacks.get(key) ?? 1) - 1;
      if (next <= 0) this.floatStacks.delete(key);
      else this.floatStacks.set(key, next);
    }, 280);
    const jitter = ((stack % 5) - 2) * 5;
    const lift = 28 + stack * 10;
    const size = kind === 'crit' ? 12 : 11;
    this.spawnFloater(
      entry.root.x + jitter,
      entry.root.y - lift,
      `${prefix}${shown}`,
      color,
      size,
      1200,
    );
  }

  private floatLabel(
    x: number,
    y: number,
    label: string,
    color: number,
    kind: 'out' | 'in' | 'tag' | 'heal' = 'out',
  ): void {
    const size = kind === 'tag' ? 9 : 10;
    this.spawnFloater(x, y, label, color, size, 1000);
  }

  /** Legacy helpers used by loot / words / level-up. */
  private float(entry: SpriteEntry, amount: number, color: number, sign = '-', _size = 11): void {
    const shown = amount > 0 ? Math.max(1, Math.round(amount)) : 0;
    const kind = sign === '+' ? 'heal' : 'out';
    this.floatDamage(entry, shown, color, kind);
  }

  private floatFree(x: number, y: number, label: string, color: number, size = 9): void {
    this.spawnFloater(x, y, label, color, size, 1100);
  }

  private spawnFloater(
    x: number,
    y: number,
    label: string,
    color: number,
    size: number,
    life: number,
  ): void {
    const layer = this.fx;
    if (!layer || layer.destroyed) return;
    // Keep fx above floor/actors so hit numbers are never buried.
    if (this.world && layer.parent === this.world) this.world.addChild(layer);
    const text = new Text({
      text: label,
      resolution: 2,
      style: {
        fill: color,
        fontFamily: 'Verdana, Geneva, Tahoma, sans-serif',
        fontSize: size,
        fontWeight: 'bold',
        stroke: { color: 0x000000, width: 3, join: 'round' },
        dropShadow: {
          color: 0x000000,
          alpha: 1,
          blur: 0,
          distance: 1,
          angle: Math.PI / 2,
        },
        align: 'center',
        padding: 3,
      },
    });
    text.anchor.set(0.5);
    text.roundPixels = true;
    text.x = x;
    text.y = y;
    text.zIndex = 2000;
    layer.addChild(text);
    this.floaters.push({
      text,
      life,
      maxLife: life,
      driftX: (Math.random() - 0.5) * 0.01,
    });
  }

  private tickFloaters(delta: number): void {
    this.floaters = this.floaters.filter((floater) => {
      if (floater.text.destroyed) return false;
      floater.life -= delta;
      const t = 1 - floater.life / floater.maxLife;
      floater.text.y -= delta * 0.045;
      floater.text.x += delta * floater.driftX;
      floater.text.alpha = t < 0.65 ? 1 : Math.max(0, (1 - t) / 0.35);
      if (floater.life > 0) return true;
      floater.text.destroy();
      return false;
    });
  }
}

function placeholderTexture(color: number): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 48;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
    ctx.fillRect(8, 12, 16, 28);
    ctx.fillStyle = '#111';
    ctx.fillRect(12, 6, 8, 8);
  }
  return Texture.from(canvas);
}

function vitalColor(ratio: number): number {
  if (ratio > 0.6) return HP_GREEN;
  if (ratio > 0.3) return HP_YELLOW;
  return HP_RED;
}

function nameColorFor(ratio: number): number {
  if (ratio > 0.6) return NAME_GREEN;
  if (ratio > 0.3) return NAME_YELLOW;
  return NAME_RED;
}

interface SpriteOpaqueBounds {
  minX: number;
  maxX: number;
  maxY: number;
}

/** Opaque pixel bounds of a cropped atlas frame (for centering on the 32px SQM). */
function opaqueSpriteBounds(texture: Texture): SpriteOpaqueBounds | null {
  const frame = texture.frame;
  const key = ((frame.x * 4099 + frame.y) * 4099 + frame.width) * 31 + frame.height;
  const cached = BOUNDS_CACHE.get(key);
  if (cached) return cached;

  const resource = texture.source.resource as CanvasImageSource | undefined;
  if (!resource || frame.width <= 0 || frame.height <= 0) return null;

  try {
    const canvas = document.createElement('canvas');
    canvas.width = frame.width;
    canvas.height = frame.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(
      resource,
      frame.x, frame.y, frame.width, frame.height,
      0, 0, frame.width, frame.height,
    );
    const pixels = ctx.getImageData(0, 0, frame.width, frame.height).data;
    let minX = frame.width;
    let maxX = -1;
    let maxY = -1;
    for (let row = 0; row < frame.height; row += 1) {
      const offset = row * frame.width * 4;
      for (let col = 0; col < frame.width; col += 1) {
        if ((pixels[offset + col * 4 + 3] ?? 0) <= 24) continue;
        if (col < minX) minX = col;
        if (col > maxX) maxX = col;
        if (row > maxY) maxY = row;
      }
    }
    if (maxX < 0) return null;
    const bounds = { minX, maxX, maxY };
    BOUNDS_CACHE.set(key, bounds);
    return bounds;
  } catch {
    return null;
  }
}

/**
 * Tibia Global tile sit — feet on the SQM bottom edge, art centered horizontally.
 * Same rules as `sitOnTile` in scenes.ts, adapted for anchor-at-feet containers.
 */
function sitSpriteOnTile(sprite: AnimatedSprite, scaleX = 1): void {
  if (sprite.label === 'gerado') {
    // Desenho gerado ou arte da IA (Cyberidle): já centrado no canvas, pés ~3 px acima da borda.
    sprite.anchor.set(0.5, 1);
    sprite.x = 0;
    sprite.y = Math.round(3 * Math.abs(sprite.scale.y));
    return;
  }
  const frame = sprite.texture.frame;
  const w = frame.width;
  const h = frame.height;
  sprite.anchor.set(0.5, 1);
  const bounds = opaqueSpriteBounds(sprite.texture);
  if (bounds) {
    const centerX = (bounds.minX + bounds.maxX + 1) / 2;
    sprite.x = (w / 2 - centerX) * (scaleX < 0 ? -1 : 1);
    sprite.y = h - (bounds.maxY + 1);
  } else {
    sprite.x = 0;
    sprite.y = Math.max(0, h - TILE);
  }
}

/** First opaque row of the current frame, measured from the feet. */
function visualHeadY(sprite: AnimatedSprite): number {
  const texture = sprite.texture;
  const frame = texture.frame;
  const key = ((frame.x * 4099 + frame.y) * 4099 + frame.width) * 31 + frame.height;
  const cached = HEAD_CACHE.get(key);
  if (cached !== undefined) return -cached;

  const fallback = frame.height >= 48 ? frame.height - 14 : Math.max(20, frame.height);
  const resource = texture.source.resource as CanvasImageSource | undefined;
  if (!resource || frame.width <= 0 || frame.height <= 0) {
    HEAD_CACHE.set(key, fallback);
    return -fallback;
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = frame.width;
    canvas.height = frame.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      HEAD_CACHE.set(key, fallback);
      return -fallback;
    }
    ctx.drawImage(
      resource,
      frame.x, frame.y, frame.width, frame.height,
      0, 0, frame.width, frame.height,
    );
    const pixels = ctx.getImageData(0, 0, frame.width, frame.height).data;
    for (let row = 0; row < frame.height; row += 1) {
      const offset = row * frame.width * 4;
      for (let col = 0; col < frame.width; col += 1) {
        if ((pixels[offset + col * 4 + 3] ?? 0) > 24) {
          const fromFeet = frame.height - row;
          HEAD_CACHE.set(key, fromFeet);
          return -fromFeet;
        }
      }
    }
  } catch {
    // WebGL-only atlas pages cannot be sampled; use the cropped guess.
  }
  HEAD_CACHE.set(key, fallback);
  return -fallback;
}

function drawCave(): Graphics {
  const g = new Graphics();
  const stone = [0x3a3732, 0x2c2a26, 0x45413b, 0x33302b];
  for (let y = 0; y < ROWS; y += 1) {
    for (let x = 0; x < COLS; x += 1) {
      g.rect(x * TILE, y * TILE, TILE, TILE);
      g.fill(stone[(x * 3 + y * 5) % stone.length] ?? 0x33302b);
      g.rect(x * TILE, y * TILE, TILE, 1);
      g.fill(0x1a1816);
    }
  }
  // wooden fence
  for (let x = 1; x < COLS - 1; x += 1) {
    g.rect(x * TILE + 4, TILE + 6, 24, 6);
    g.fill(0x6a4a28);
    g.rect(x * TILE + 4, (ROWS - 2) * TILE + 20, 24, 6);
    g.fill(0x6a4a28);
  }
  for (let y = 2; y < ROWS - 2; y += 1) {
    g.rect(TILE + 6, y * TILE + 4, 6, 24);
    g.fill(0x6a4a28);
    g.rect((COLS - 2) * TILE + 20, y * TILE + 4, 6, 24);
    g.fill(0x6a4a28);
  }
  // campfire
  g.circle(3 * TILE + 16, 8 * TILE + 16, 7);
  g.fill(0xe07030);
  g.circle(3 * TILE + 16, 8 * TILE + 16, 3);
  g.fill(0xffd27a);
  // barrels
  g.roundRect(9 * TILE + 8, 8 * TILE + 6, 16, 20, 3);
  g.fill(0x5a3d22);
  g.roundRect(2 * TILE + 8, 3 * TILE + 6, 16, 20, 3);
  g.fill(0x5a3d22);
  return g;
}

let shared: CombatScene | null = null;
let holds = 0;

/**
 * One Pixi application for the hunt viewport.
 *
 * React Strict Mode mounts, unmounts, and remounts in the same tick. Destroying
 * that first WebGL context used to wipe the shared atlases, so the remount
 * drew an empty cave. Keep the GPU scene alive across that bounce.
 */
export function acquireCombatScene(): CombatScene {
  shared ??= new CombatScene();
  holds += 1;
  return shared;
}

export function releaseCombatScene(scene: CombatScene): void {
  if (shared !== scene) {
    scene.detach();
    scene.destroy();
    return;
  }
  holds = Math.max(0, holds - 1);
  scene.detach();
  queueMicrotask(() => {
    if (holds > 0 || shared !== scene) return;
    scene.destroy();
    if (shared === scene) shared = null;
  });
}
