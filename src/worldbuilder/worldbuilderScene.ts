import * as THREE from 'three';
import { createMulberry32, hash1D } from '../sim/prng';
import { createFiniteGuardPass } from '../visual/finiteGuard';
import { createLensingPass, projectLens, type ScreenLens } from '../visual/lensingPass';
import { OrbitalTraffic, createZodiacalBand, lanesForBody, type TrafficLane } from '../visual/scaleAndDepth';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { createCinematicGradePass } from '../scene/cinematicGradePass';
import { createNebulaBackdropTexture } from '../scene/textures';
import { prefersReducedMotion } from '../livingAll/soundAndLedger';
import type {
  CelestialBodyConfig,
  SceneEntityConfig,
  StarConfig,
  StarSystemDefinition,
} from './types';
import { createPlanetVisual, createStarVisual, type PlanetVisualRig, type StarVisualRig } from './astronomicalMaterials';
import { loadWorldbuilderEntity, type LoadedEntityVisual } from './entityFactory';
import { WorldbuilderCausalEffect } from './causalEffects';
import { CameraDirector } from './cameraDirector';
import { ScenarioDirector } from './scenarioDirector';
import { StarsilkFlow } from '../livingAll/starsilkRibbon';
import { createZipGateRig, traverseHookshotGate, type ZipGateRig } from '../livingAll/zipGateSystem';
import { createBlackHoleRig, type BlackHoleRig } from '../livingAll/starKnifeSystem';
import { applyRenderProfile, RENDER_PROFILES, type LivingAllRenderProfileId } from '../livingAll/renderProfiles';
import { decodeBase64GlbToBlobUrl } from '../livingAll/assetPersistence';
import type { LivingAllExtendedSystem, ZipGateConfig } from '../livingAll/locationTypes';
import { LocationLoadCoordinator, type LocationLoadToken } from '../cartographer/locationTransaction';
import { evaluateEllipticalOrbitPoint, sampleOrbitTrajectory } from '../cartographer/orbitalTruth';
import type { AnimationLodTier, EntityAnimatorHandle } from '../cartographer/entityArticulation';
import { TouchInteractionEngine } from '../cartographer/touchEngine';
import { STAR_LIGHT_INTENSITY, StellarLightRig, type StellarSource } from '../visual/lightRig';
import { setAtmosphereQuality } from '../visual/atmosphere';
import { EnvironmentField, setActiveEnvironmentField, type FieldSource } from '../visual/environmentField';
import { PlanetaryMemory, memoryKindForEffect } from '../visual/planetaryMemory';
import { getDraxisEntry } from '../draxis/draxisRegistry';
import { CameraTrauma, SpatialEventBus, releaseTime, type SpatialEvent } from '../visual/eventBus';
import { updateEmissiveActivity } from '../visual/materialStandard';
import { bindCanvasInput } from '../cartographer/canvasInputBinding';

const isVec3 = (v: [number, number, number] | null): v is [number, number, number] => v !== null;

interface BodyRuntime {
  cfg: CelestialBodyConfig;
  rig: PlanetVisualRig;
  orbitLine: THREE.Line;
}

interface EntityRuntime {
  cfg: SceneEntityConfig;
  visual: LoadedEntityVisual;
  effect: WorldbuilderCausalEffect;
}

interface InfallTrack {
  r: number;
  angle: number;
  y: number;
  angularVel: number;
  radialVel: number;
  consumed: boolean;
  colorHex: number;
}

export class WorldbuilderScene {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;
  public readonly controls: OrbitControls;
  public readonly transformControls: TransformControls;
  public readonly cameraDirector = new CameraDirector();
  public readonly scenarioDirector = new ScenarioDirector();

  private system: LivingAllExtendedSystem | null = null;
  private stars = new Map<string, { cfg: StarConfig; rig: StarVisualRig }>();
  private ribbons = new Map<string, StarsilkFlow>();
  /** Living fraction per inhabited body (falls while Drakken work nearby). */
  private bodyPopulation = new Map<string, number>();
  private blackHoles = new Map<string, BlackHoleRig>();
  private zipGates = new Map<string, ZipGateRig>();
  private bodies = new Map<string, BodyRuntime>();
  private entities = new Map<string, EntityRuntime>();
  private externalUrls = new Map<string, string>();
  private preCollapseSnapshot: string | null = null;
  private infallTracks = new Map<string, InfallTrack>();
  private collapseElapsed = 0;
  private destructionStats = { bodiesConsumed: 0, entitiesConsumed: 0, gatesConsumed: 0 };

  // Shared Light and Matter: space is dark; fill comes from the rig's tiny ambient + bounce.
  private ambientLight = new THREE.AmbientLight(0x334155, 0.07);
  public readonly lightRig = new StellarLightRig();
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private cinematicGradePass: ShaderPass;
  private envRenderTarget: THREE.WebGLRenderTarget;
  private nebulaDome: THREE.Mesh;
  private authoringGroup = new THREE.Group();
  private gridHelper = new THREE.GridHelper(180, 36, 0x334155, 0x1e293b);
  private starfield: THREE.Points;

  private simTime = 0;
  private isPlaying = true;
  private simSpeed = 1.0;
  private editMode = false;
  private selectedId: string | null = null;
  private renderProfile: LivingAllRenderProfileId = 'astronomical_realism';
  private animationLod: AnimationLodTier = 'high_fidelity';
  private readonly loadCoordinator = new LocationLoadCoordinator();

  private onTransformCommitted?: (id: string, pos: [number, number, number], rotDeg: [number, number, number], scale: number) => void;
  private onStarLongPress?: (starId: string) => void;
  private onEntitySpawned?: (entityId: string) => void;
  private onClearSelection?: () => void;

  private onPlacementTap?: (pos: [number, number, number]) => void;
  private onStylusStroke?: (points: [number, number, number][], pressures: number[]) => void;
  private disposeInput: (() => void) | null = null;
  private qualityPixelCap = 2;
  private followId: string | null = null;
  private lastFollowPos: THREE.Vector3 | null = null;
  private flyTo: { fromPos: THREE.Vector3; fromTarget: THREE.Vector3; offset: THREE.Vector3; t: number } | null = null;
  private lastTap: { x: number; y: number; t: number } | null = null;
  private readonly lensingPass = createLensingPass();
  private readonly blackHoleRadii = new Map<string, number>();
  private readonly traffic = new OrbitalTraffic(30, 0.22);
  private readonly trafficCenters = new Map<string, THREE.Vector3>();
  private zodiacal: THREE.Mesh | null = null;
  private readonly events = new SpatialEventBus();
  public readonly field = new EnvironmentField(1, 0.25, 0.05);
  private readonly trauma = new CameraTrauma(0.9, 0.025, 0.7);
  private pendingCollapse: { event: SpatialEvent; onCollapsed?: () => void } | null = null;
  private annotationGroup = new THREE.Group();
  private strokePreview = new THREE.Line(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: 0x7bf4ff, transparent: true, opacity: 0.9 }),
  );
  private placementMarker = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 1.3, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthTest: false }),
  );

  constructor(
    private readonly hostEl: HTMLElement,
    public readonly touchEngine: TouchInteractionEngine = new TouchInteractionEngine(),
  ) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      logarithmicDepthBuffer: true,
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.setSize(hostEl.clientWidth || window.innerWidth, hostEl.clientHeight || window.innerHeight);

    this.camera = new THREE.PerspectiveCamera(
      45,
      (hostEl.clientWidth || window.innerWidth) / Math.max(1, hostEl.clientHeight || window.innerHeight),
      0.05,
      80000,
    );
    this.camera.position.set(0, 75, 130);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    // Navigation: zoom toward the cursor; dragging while anchored keeps following the anchor
    // (free orbit around a moving body) instead of dropping it.
    this.controls.zoomToCursor = true;
    this.controls.zoomSpeed = 1.2;
    this.controls.screenSpacePanning = true;
    this.controls.addEventListener('start', () => {
      if (this.cameraDirector.state.anchorId) this.followId = this.cameraDirector.state.anchorId;
      this.cameraDirector.state.aimId = null;
      this.cameraDirector.state.anchorId = null;
      this.flyTo = null;
    });

    this.transformControls = new TransformControls(this.camera, this.renderer.domElement);
    this.transformControls.addEventListener('dragging-changed', (ev) => {
      this.controls.enabled = !ev.value;
      this.touchEngine.setTransformDragging(Boolean(ev.value));
      if (!ev.value && this.selectedId) {
        const obj = this.transformControls.object;
        if (obj) {
          this.onTransformCommitted?.(
            this.selectedId,
            [Number(obj.position.x.toFixed(2)), Number(obj.position.y.toFixed(2)), Number(obj.position.z.toFixed(2))],
            [
              Number(THREE.MathUtils.radToDeg(obj.rotation.x).toFixed(1)),
              Number(THREE.MathUtils.radToDeg(obj.rotation.y).toFixed(1)),
              Number(THREE.MathUtils.radToDeg(obj.rotation.z).toFixed(1)),
            ],
            Number(obj.scale.x.toFixed(3)),
          );
        }
      }
    });

    this.scene.background = new THREE.Color(0x03050a);
    this.envRenderTarget = this.lightRig.buildEnvironment(this.renderer)!;
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.add(this.ambientLight);

    const nebTex = createNebulaBackdropTexture();
    this.nebulaDome = new THREE.Mesh(
      new THREE.SphereGeometry(24000, 32, 20),
      new THREE.MeshBasicMaterial({ map: nebTex, side: THREE.BackSide, depthWrite: false, transparent: true, opacity: 0.72 }),
    );
    this.scene.add(this.nebulaDome);

    this.starfield = this.buildStarfield();
    this.scene.add(this.starfield);
    this.scene.add(this.traffic.group);

    const initW = hostEl.clientWidth || window.innerWidth;
    const initH = Math.max(1, hostEl.clientHeight || window.innerHeight);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(createFiniteGuardPass());
    this.composer.addPass(this.lensingPass);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(initW, initH), 0.36, 0.54, 0.85);
    this.composer.addPass(this.bloomPass);
    this.cinematicGradePass = createCinematicGradePass();
    this.composer.addPass(this.cinematicGradePass);
    this.composer.addPass(new OutputPass());

    this.authoringGroup.add(this.gridHelper);
    this.authoringGroup.visible = false;
    this.scene.add(this.authoringGroup);
    this.scene.add(this.transformControls.getHelper());
    this.transformControls.getHelper().visible = false;

    this.scene.add(this.annotationGroup);
    this.strokePreview.visible = false;
    this.scene.add(this.strokePreview);
    this.placementMarker.visible = false;
    this.scene.add(this.placementMarker);
    this.bindCanvasGestures();
  }

  /**
   * All canvas gestures are arbitrated by the shared TouchInteractionEngine (R26):
   * taps select/clear, stationary long-press opens contextual actions (the Star Knife
   * *prompt* only — extraction still needs explicit confirmation), precision taps place
   * the crosshair target, and pen strokes in stylus mode annotate without orbiting.
   */
  private bindCanvasGestures(): void {
    const dom = this.renderer.domElement;
    this.disposeInput = bindCanvasInput(
      this.touchEngine,
      {
        onTap: (x, y) => this.handleCanvasTap(x, y),
        onLongPress: (x, y) => {
          const starId = this.pickStarAt(x, y);
          if (starId) this.onStarLongPress?.(starId);
        },
        onPlacementTap: (x, y) => {
          const p = this.screenToEcliptic(x, y);
          if (p) this.onPlacementTap?.(p);
        },
        onStylusProgress: (samples) => {
          this.setStrokePreview(samples.map((s) => this.screenToEcliptic(s.x, s.y)).filter(isVec3));
        },
        onStylusStroke: (samples) => {
          this.setStrokePreview([]);
          const pts: [number, number, number][] = [];
          const pressures: number[] = [];
          for (const smp of samples) {
            const w = this.screenToEcliptic(smp.x, smp.y);
            if (w) {
              pts.push(w);
              pressures.push(Number(smp.pressure.toFixed(3)));
            }
          }
          if (pts.length >= 2) this.onStylusStroke?.(pts, pressures);
        },
      },
      {
        listenOn: this.hostEl,
        accept: (e) => e.target === dom,
        toLocal: (cx, cy) => {
          const r = dom.getBoundingClientRect();
          return { x: cx - r.left, y: cy - r.top };
        },
      },
    );
  }

  private canvasNdc(x: number, y: number): THREE.Vector2 {
    const dom = this.renderer.domElement;
    const w = dom.clientWidth || 1;
    const h = dom.clientHeight || 1;
    return new THREE.Vector2((x / w) * 2 - 1, -(y / h) * 2 + 1);
  }

  private pickStarAt(x: number, y: number): string | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.canvasNdc(x, y), this.camera);
    for (const [starId, s] of this.stars.entries()) {
      if (ray.intersectObject(s.rig.group, true).length > 0) return starId;
    }
    return null;
  }

  private handleCanvasTap(x: number, y: number): void {
    if (this.transformControls.dragging) return;
    // Double-tap / double-click: fly to what's under the finger, or release on empty space.
    const now = performance.now();
    if (this.lastTap && now - this.lastTap.t < 360 && Math.hypot(x - this.lastTap.x, y - this.lastTap.y) < 30) {
      this.lastTap = null;
      this.focusObject(this.pickFocusAt(x, y));
      return;
    }
    this.lastTap = { x, y, t: now };
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.canvasNdc(x, y), this.camera);
    const targets: THREE.Object3D[] = [
      ...Array.from(this.stars.values(), (s) => s.rig.group),
      ...Array.from(this.bodies.values(), (b) => b.rig.group),
      ...Array.from(this.entities.values(), (ent) => ent.visual.group),
      ...Array.from(this.zipGates.values(), (g) => g.group),
    ];
    if (ray.intersectObjects(targets, true).length === 0) {
      this.releaseFocus();
      if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
        document.activeElement.blur();
      }
      this.onClearSelection?.();
    }
  }

  /** Projects a canvas-local point onto the system's ecliptic plane (y = 0). */
  public screenToEcliptic(x: number, y: number): [number, number, number] | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.canvasNdc(x, y), this.camera);
    const hit = new THREE.Vector3();
    if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit)) return null;
    return [Number(hit.x.toFixed(2)), 0, Number(hit.z.toFixed(2))];
  }

  /** Projects the centre of the viewport onto the ecliptic plane (crosshair default). */
  public viewportCenterOnEcliptic(): [number, number, number] | null {
    const dom = this.renderer.domElement;
    return this.screenToEcliptic((dom.clientWidth || 1) / 2, (dom.clientHeight || 1) / 2);
  }

  public setPlacementMarker(pos: [number, number, number] | null): void {
    if (!pos) {
      this.placementMarker.visible = false;
      return;
    }
    this.placementMarker.position.set(pos[0], pos[1], pos[2]);
    this.placementMarker.visible = true;
  }

  private setStrokePreview(points: [number, number, number][]): void {
    this.strokePreview.geometry.dispose();
    this.strokePreview.geometry = new THREE.BufferGeometry().setFromPoints(
      points.map((p) => new THREE.Vector3(p[0], p[1] + 0.05, p[2])),
    );
    this.strokePreview.visible = points.length >= 2;
  }

  /** Renders stylus polylines and point notes on the ecliptic plane. */
  public setAnnotationOverlays(
    annotations: { id: string; kind: string; points: [number, number, number][]; colorHex: string; pressures?: number[] }[],
  ): void {
    this.annotationGroup.children.slice().forEach((child) => {
      this.annotationGroup.remove(child);
      const obj = child as THREE.Line | THREE.Mesh;
      obj.geometry?.dispose();
      (obj.material as THREE.Material)?.dispose();
    });
    for (const ann of annotations) {
      const color = new THREE.Color(ann.colorHex || '#38bdf8');
      if (ann.points.length >= 2) {
        const geo = new THREE.BufferGeometry().setFromPoints(
          ann.points.map((p) => new THREE.Vector3(p[0], p[1] + 0.05, p[2])),
        );
        // Pen pressure modulates per-vertex brightness (WebGL line width is fixed at 1px).
        const cols = new Float32Array(ann.points.length * 3);
        ann.points.forEach((_, i) => {
          const pr = ann.pressures?.[i] ?? 0.6;
          const k = 0.35 + Math.min(1, Math.max(0, pr)) * 0.9;
          cols[i * 3] = color.r * k;
          cols[i * 3 + 1] = color.g * k;
          cols[i * 3 + 2] = color.b * k;
        });
        geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95 }));
        line.name = ann.id;
        this.annotationGroup.add(line);
      } else if (ann.points.length === 1) {
        const pin = new THREE.Mesh(new THREE.OctahedronGeometry(0.6), new THREE.MeshBasicMaterial({ color }));
        pin.position.set(ann.points[0][0], ann.points[0][1] + 0.6, ann.points[0][2]);
        pin.name = ann.id;
        this.annotationGroup.add(pin);
      }
    }
  }

  private buildStarfield(): THREE.Points {
    const count = 4200;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const palette = [
      new THREE.Color(0xf1f5f9),
      new THREE.Color(0x93c5fd),
      new THREE.Color(0xfde68a),
      new THREE.Color(0xfdba74),
    ];
    const rng = createMulberry32(20260410);
    for (let i = 0; i < count; i++) {
      const r = 1400 + rng() * 2600;
      const theta = rng() * Math.PI * 2;
      const bandBias = i < count * 0.38 ? (rng() - 0.5) * 0.45 : Math.acos(2 * rng() - 1) - Math.PI / 2;
      const phi = Math.PI / 2 + bandBias;
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.cos(phi);
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const mag = Math.pow(rng(), 1.9);
      const lum = 0.62 + mag * 0.88;
      sizes[i] = 1.6 + mag * 3.4;
      const c = palette[i % palette.length];
      col[i * 3] = c.r * lum;
      col[i * 3 + 1] = c.g * lum;
      col[i * 3 + 2] = c.b * lum;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    const pixelRatio = this.renderer.getPixelRatio();
    const mat = new THREE.ShaderMaterial({
      uniforms: { uPixelRatio: { value: pixelRatio } },
      vertexShader: `
        uniform float uPixelRatio;
        attribute float aSize;
        attribute vec3 color;
        varying vec3 vColor;
        void main() {
          vColor = color;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * uPixelRatio, 1.6 * uPixelRatio, 7.0 * uPixelRatio);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
          if (d > 1.0) discard;
          float core = exp(-d * d * 3.6);
          float halo = (1.0 - d) * 0.5;
          float alpha = clamp(core + halo, 0.0, 1.0);
          gl_FragColor = vec4(vColor * alpha, alpha);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    return new THREE.Points(geo, mat);
  }

  public mount(): void {
    if (!this.renderer.domElement.parentElement) {
      this.hostEl.appendChild(this.renderer.domElement);
    }
    this.resize();
  }

  public unmount(): void {
    this.renderer.domElement.remove();
  }

  public resize(): void {
    const w = this.hostEl.clientWidth || window.innerWidth;
    const h = Math.max(1, this.hostEl.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  public setOnTransformCommitted(
    cb: (id: string, pos: [number, number, number], rotDeg: [number, number, number], scale: number) => void,
  ): void {
    this.onTransformCommitted = cb;
  }

  public setOnStarLongPress(cb: (starId: string) => void): void {
    this.onStarLongPress = cb;
  }

  /** Feeds the shared light rig: real stars, the largest bodies as occluders, active emitters. */
  private syncLightRig(collapsed: boolean): void {
    const tmp = new THREE.Vector3();
    const stars: StellarSource[] = [];
    if (!collapsed) {
      this.stars.forEach((s) => {
        s.rig.group.getWorldPosition(tmp);
        stars.push({ position: tmp.clone(), color: new THREE.Color(s.cfg.colorHex), radius: s.cfg.radius, intensity: 1.15 });
      });
    }
    this.lightRig.setStars(stars);
    const occ: { center: THREE.Vector3; radius: number }[] = [];
    this.bodies.forEach((b) => {
      b.rig.group.getWorldPosition(tmp);
      occ.push({ center: tmp.clone(), radius: b.cfg.radius });
    });
    occ.sort((a, b) => b.radius - a.radius);
    this.lightRig.setOccluders(occ);
    if (!collapsed) {
      this.entities.forEach((ent) => {
        if (!ent.cfg.effectEnabled || !ent.cfg.visible) return;
        ent.visual.group.getWorldPosition(tmp);
        this.lightRig.submitEmitter(tmp, ent.cfg.effectColor || '#38bdf8', 0.55 * ent.cfg.effectIntensity, 2.5 * ent.cfg.effectReach * ent.cfg.scale);
      });
    }
    this.lightRig.commitEmitters();
  }

  /**
   * Starsilk from death: inhabited worlds trickle strands while their people live, lose
   * population (and release more) while a Drakken works near them, and stop when no one is left.
   */
  private recordDeaths(dt: number): void {
    const tmp = new THREE.Vector3();
    const bodyPos = new THREE.Vector3();
    this.bodies.forEach((b, id) => {
      if (!b.cfg.inhabitedLights) return;
      let pop = this.bodyPopulation.get(id) ?? 1;
      b.rig.group.getWorldPosition(bodyPos);
      this.entities.forEach((ent) => {
        if (!ent.cfg.effectEnabled || !ent.cfg.visible) return;
        ent.visual.group.getWorldPosition(tmp);
        if (tmp.distanceTo(bodyPos) < b.cfg.radius * 4) pop -= dt * 0.012 * ent.cfg.effectIntensity;
      });
      pop = Math.max(0, pop);
      this.bodyPopulation.set(id, pop);
      // Nearest star receives this world's dead.
      let nearest: string | null = null;
      let best = Infinity;
      this.stars.forEach((st, sid) => {
        const d = st.rig.group.getWorldPosition(tmp).distanceTo(bodyPos);
        if (d < best) {
          best = d;
          nearest = sid;
        }
      });
      if (!nearest) return;
      const flow = this.ribbons.get(nearest);
      const starPos = this.stars.get(nearest)!.rig.group.getWorldPosition(new THREE.Vector3());
      flow?.recordPopulation({ id, position: bodyPos.clone(), radius: b.cfg.radius }, pop, dt, this.simTime, starPos);
    });
  }

  /** Planetary Memory: entities working close to a body leave marks where they act. */
  private recordPlanetaryMemory(dt: number): void {
    if (dt <= 0) return;
    const tmp = new THREE.Vector3();
    this.entities.forEach((ent) => {
      if (!ent.cfg.effectEnabled || !ent.cfg.visible) return;
      ent.visual.group.getWorldPosition(tmp);
      let best: BodyRuntime | null = null;
      let bestD = Infinity;
      this.bodies.forEach((b) => {
        const d = b.rig.group.getWorldPosition(new THREE.Vector3()).distanceTo(tmp) / b.cfg.radius;
        if (d < bestD) {
          bestD = d;
          best = b;
        }
      });
      const body = best as BodyRuntime | null;
      if (!body || bestD > 4) return;
      body.rig.surfaceMesh.updateMatrixWorld();
      const local = body.rig.surfaceMesh.worldToLocal(tmp.clone());
      const { lat, lon } = PlanetaryMemory.toLatLon(local);
      const kind = memoryKindForEffect(ent.cfg.kind === 'drakken' ? getDraxisEntry(ent.cfg.assetId)?.effectProfile?.kind : undefined);
      body.rig.memory.deposit(lat, lon, kind, dt * 0.04 * ent.cfg.effectIntensity, 0.3);
    });
  }

  /** Real Distance: traffic around inhabited worlds (scale witnesses) and the zodiacal band. */
  private buildScaleAndDepth(sys: StarSystemDefinition, collapsed: boolean): void {
    this.trafficCenters.clear();
    const lanes: TrafficLane[] = [];
    if (!collapsed) {
      sys.bodies.forEach((b, i) => {
        const civil = b.inhabitedLights || b.planetType === 'inhabited' || b.planetType === 'oceanic' || b.planetType === 'terrestrial';
        if (!civil) return;
        const center = new THREE.Vector3();
        this.trafficCenters.set(b.id, center);
        lanes.push(...lanesForBody(center, b.radius, (sys.seed ?? 1) * 131 + i * 17, b.inhabitedLights ? 4 : 2));
      });
    }
    this.traffic.setLanes(lanes);
    if (this.zodiacal) {
      this.scene.remove(this.zodiacal);
      this.zodiacal.geometry.dispose();
      (this.zodiacal.material as THREE.Material).dispose();
      this.zodiacal = null;
    }
    if (!collapsed && sys.stars.length > 0) {
      const extent = Math.max(80, ...sys.bodies.map((b) => b.orbit.semiMajorAxis * 1.35));
      this.zodiacal = createZodiacalBand(extent, this.lightRig, this.field);
      this.zodiacal.position.y = sys.stars[0].position[1];
      this.scene.add(this.zodiacal);
    }
  }

  private updateTraffic(): void {
    this.trafficCenters.forEach((center, id) => {
      this.bodies.get(id)?.rig.group.getWorldPosition(center);
    });
    this.traffic.update(this.simTime);
  }

  /** Real Gravity: black holes and lensing-kind Drakken bend the background. */
  private updateLenses(): void {
    const lenses: ScreenLens[] = [];
    const tmp = new THREE.Vector3();
    this.camera.updateMatrixWorld();
    this.blackHoles.forEach((bh, id) => {
      const l = projectLens(this.camera, bh.group.getWorldPosition(tmp), (this.blackHoleRadii.get(id) ?? 5) * 2.6, 1);
      if (l) lenses.push(l);
    });
    this.entities.forEach((ent) => {
      if (!ent.cfg.effectEnabled || ent.cfg.kind !== 'drakken' || !ent.cfg.visible) return;
      if (getDraxisEntry(ent.cfg.assetId)?.effectProfile?.kind !== 'gravitational_lensing') return;
      const l = projectLens(this.camera, ent.visual.group.getWorldPosition(tmp), 1.4 * ent.cfg.scale * ent.cfg.effectReach, 0.22 * Math.min(1.5, ent.cfg.effectIntensity));
      if (l) lenses.push(l);
    });
    lenses.sort((a, b) => b.thetaE * b.strength - a.thetaE * a.strength);
    const size = this.renderer.getSize(new THREE.Vector2());
    this.lensingPass.setLenses(lenses, size.x / Math.max(1, size.y));
  }

  /** The Flux Field: stellar outflow, body wells, black-hole infall, Drakken vortices, event fronts. */
  private syncEnvironmentField(collapsed: boolean): void {
    const tmp = new THREE.Vector3();
    const sources: FieldSource[] = [];
    if (!collapsed) {
      this.stars.forEach((s) => {
        sources.push({ kind: 'outflow', position: s.rig.group.getWorldPosition(new THREE.Vector3()), strength: 1.4, radius: s.cfg.radius * 1.6 });
      });
    }
    this.blackHoles.forEach((bh) => {
      sources.push({ kind: 'well', position: bh.group.getWorldPosition(new THREE.Vector3()), strength: 4, radius: 30 });
    });
    this.bodies.forEach((b) => {
      sources.push({ kind: 'well', position: b.rig.group.getWorldPosition(new THREE.Vector3()), strength: 0.35, radius: b.cfg.radius * 3 });
    });
    this.entities.forEach((ent) => {
      if (!ent.cfg.effectEnabled || ent.cfg.kind !== 'drakken') return;
      const kind = getDraxisEntry(ent.cfg.assetId)?.effectProfile?.kind;
      if (kind !== 'barometric_vortex' && kind !== 'orbital_extrusion') return;
      ent.visual.group.getWorldPosition(tmp);
      sources.push({ kind: 'vortex', position: tmp.clone(), strength: 1.2 * ent.cfg.effectIntensity, radius: 4 * ent.cfg.effectReach * ent.cfg.scale });
    });
    this.field.setTime(this.simTime);
    this.field.setSourcesWithEvents(sources, this.events);
    setActiveEnvironmentField(this.field);
  }

  /** Rebuilds the reflection environment from the real stars when they change. */
  private refreshLightEnvironment(): void {
    this.syncLightRig(Boolean(this.system?.locationMeta?.starCollapsed));
    const rt = this.lightRig.buildEnvironment(this.renderer, new THREE.Vector3(), this.envRenderTarget);
    if (rt) {
      this.envRenderTarget.dispose();
      this.envRenderTarget = rt;
      this.scene.environment = rt.texture;
    }
  }

  public setOnPlacementTap(cb: (pos: [number, number, number]) => void): void {
    this.onPlacementTap = cb;
  }

  public setOnStylusStroke(cb: (points: [number, number, number][], pressures: number[]) => void): void {
    this.onStylusStroke = cb;
  }

  public setOnEntitySpawned(cb: (entityId: string) => void): void {
    this.onEntitySpawned = cb;
  }

  public setOnClearSelection(cb: () => void): void {
    this.onClearSelection = cb;
  }

  public releaseFocus(): void {
    this.cameraDirector.state.aimId = null;
    this.cameraDirector.state.anchorId = null;
    this.selectObject(null);
    this.controls.enabled = true;
  }

  /** R33: quality preset caps pixel ratio (on top of the render profile's cap) and bloom. */
  public applyQuality(spec: { id?: string; pixelRatioCap: number; bloomEnabled: boolean }): void {
    if (spec.id) {
      this.lightRig.setQuality(spec.id);
      setAtmosphereQuality(spec.id);
    }
    this.qualityPixelCap = spec.pixelRatioCap;
    this.bloomPass.enabled = spec.bloomEnabled;
    this.applyPixelRatio();
  }

  private applyPixelRatio(): void {
    const profileCap = RENDER_PROFILES.find((p) => p.id === this.renderProfile)?.pixelRatioCap ?? 2;
    const ratio = Math.min(Math.max(1, window.devicePixelRatio || 1), profileCap, this.qualityPixelCap);
    if (Math.abs(this.renderer.getPixelRatio() - ratio) > 1e-3) {
      this.renderer.setPixelRatio(ratio);
      this.composer.setPixelRatio(ratio);
      this.resize();
    }
    const mat = this.starfield.material as THREE.ShaderMaterial;
    if (mat.uniforms?.uPixelRatio) mat.uniforms.uPixelRatio.value = ratio;
  }

  public setRenderProfile(profileId: LivingAllRenderProfileId): void {
    this.renderProfile = profileId;
    applyRenderProfile(profileId, this.renderer, this.scene, this.ambientLight);
    // Realistic profiles keep space dark; stylised/inspection profiles keep their flat fill.
    if (profileId !== 'cel_shaded_starsilk' && profileId !== 'asset_inspection') this.ambientLight.intensity *= 0.15;
    this.applyPixelRatio();
    const autoLod: AnimationLodTier =
      profileId === 'low_resource'
        ? 'low_resource'
        : profileId === 'asset_inspection'
        ? 'balanced'
        : 'high_fidelity';
    this.setAnimationLod(autoLod);
  }

  public getRenderProfile(): LivingAllRenderProfileId {
    return this.renderProfile;
  }

  public setAnimationLod(lod: AnimationLodTier): void {
    this.animationLod = lod;
    this.entities.forEach((ent) => {
      ent.visual.animator?.setAnimationLod(lod);
    });
  }

  public getAnimationLod(): AnimationLodTier {
    return this.animationLod;
  }

  public getEntityAnimator(entityId: string): EntityAnimatorHandle | null {
    return this.entities.get(entityId)?.visual.animator ?? null;
  }

  public setEditMode(enabled: boolean): void {
    this.editMode = enabled;
    this.authoringGroup.visible = enabled;
    this.bodies.forEach((b) => { b.orbitLine.visible = enabled; });
    if (!enabled) {
      this.transformControls.detach();
      this.transformControls.getHelper().visible = false;
    } else if (this.selectedId) {
      this.selectObject(this.selectedId);
    }
  }

  public setGizmoMode(mode: 'translate' | 'rotate' | 'scale'): void {
    this.transformControls.setMode(mode);
  }

  public setPlayback(playing: boolean, speed?: number): void {
    this.isPlaying = playing;
    if (typeof speed === 'number') this.simSpeed = speed;
  }

  /** Restart the location's timeline (scenario events replay from t = 0). */
  public restartTimeline(): void {
    this.simTime = 0;
    this.scenarioDirector.reset();
  }

  public getPlayback(): { playing: boolean; speed: number; simTime: number } {
    return { playing: this.isPlaying, speed: this.simSpeed, simTime: this.simTime };
  }

  public registerExternalGlb(assetKey: string, blobUrl: string): void {
    this.externalUrls.set(assetKey, blobUrl);
  }

  public async loadSystem(sys: StarSystemDefinition): Promise<void> {
    const token = this.loadCoordinator.beginLoad(sys.id);
    this.clearSystem();
    const extSys = sys as LivingAllExtendedSystem;
    this.system = extSys;
    this.simTime = 0;
    this.scenarioDirector.reset();

    // Restore embedded Base64 GLB assets if present
    for (const emb of extSys.locationMeta?.embeddedAssets || []) {
      if (!this.externalUrls.has(emb.assetKey)) {
        this.externalUrls.set(emb.assetKey, decodeBase64GlbToBlobUrl(emb));
      }
    }

    const collapsed = Boolean(extSys.locationMeta?.starCollapsed);
    const starsilkOn = extSys.locationMeta?.starsilkEnabled !== false && !collapsed;

    for (const s of sys.stars) {
      if (collapsed) {
        const bh = createBlackHoleRig(s.radius, s.position);
        this.scene.add(bh.group);
        this.blackHoles.set(s.id, bh);
        this.blackHoleRadii.set(s.id, s.radius);
      } else {
        const rig = createStarVisual(s);
        this.scene.add(rig.group);
        this.stars.set(s.id, { cfg: s, rig });
        if (starsilkOn) {
          // Starsilk is born from death: this star's flow receives strands from dying worlds
          // for which it is the nearest star.
          const ribbon = new StarsilkFlow(s.radius, sys.seed + sys.stars.indexOf(s) * 17);
          this.scene.add(ribbon.group);
          this.ribbons.set(s.id, ribbon);
        }
      }
    }

    for (const b of sys.bodies) {
      const rig = createPlanetVisual(b, this.lightRig);
      const pts = sampleOrbitTrajectory(b.orbit, 96).map(([x, y, z]) => new THREE.Vector3(x, y, z));
      const orbitLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.3 }),
      );
      orbitLine.visible = this.editMode;
      this.scene.add(rig.group, orbitLine);
      this.bodies.set(b.id, { cfg: b, rig, orbitLine });
    }

    for (const g of extSys.locationMeta?.zipGates || []) {
      const gateRig = createZipGateRig(g);
      if (collapsed) gateRig.setState('unavailable');
      this.scene.add(gateRig.group);
      this.zipGates.set(g.id, gateRig);
    }

    this.refreshLightEnvironment();
    this.buildScaleAndDepth(sys, collapsed);

    for (const e of sys.entities) {
      if (!this.loadCoordinator.isCurrent(token)) return;
      await this.spawnEntity(e, token);
    }

    if (!this.loadCoordinator.isCurrent(token)) return;
    this.updateOrbitsAndAttachments(0);
    if (sys.bookmarks[0]) {
      this.cameraDirector.applyBookmark(sys.bookmarks[0], this.camera, this.controls.target);
    }
  }

  public async spawnEntity(e: SceneEntityConfig, token?: LocationLoadToken): Promise<void> {
    const extUrl = e.externalGlbName ? this.externalUrls.get(e.externalGlbName) : undefined;
    const visual = await loadWorldbuilderEntity(e, extUrl);
    if (token && !this.loadCoordinator.isCurrent(token)) {
      visual.dispose();
      return;
    }
    visual.group.scale.setScalar(e.scale);
    visual.group.visible = e.visible;
    visual.animator?.setAnimationLod(this.animationLod);
    this.lightRig.injectIntoTree(visual.group);
    const effectKind = e.kind === 'drakken' ? getDraxisEntry(e.assetId)?.effectProfile?.kind ?? 'genesis_pulse' : 'harmonic_resonance';
    let effectSeed = 7;
    for (const ch of e.id) effectSeed = (effectSeed * 31 + ch.charCodeAt(0)) >>> 0;
    const effect = new WorldbuilderCausalEffect(e.effectColor || '#38bdf8', 96, effectKind, this.field, effectSeed);
    this.scene.add(visual.group, effect.worldGroup);
    this.entities.set(e.id, { cfg: e, visual, effect });
    this.onEntitySpawned?.(e.id);
  }

  /**
   * Star Knife: Immediately collapses the star into a persistent Black Hole,
   * withdraws Starsilk, invalidates local Zip Gates, and halts civilization lights/traffic.
   */
  public triggerStarKnifeCollapse(): boolean {
    if (!this.system || this.system.isCanon) return false;
    if (!this.system.locationMeta) {
      this.system.locationMeta = {
        schema: 'starsilk-location/1',
        locationScale: 'star_system',
        starsilkEnabled: true,
        starCollapsed: false,
        zipGates: [],
        embeddedAssets: [],
      };
    }
    if (this.system.locationMeta.starCollapsed) return false;
    this.preCollapseSnapshot = JSON.stringify(this.system);

    // Capture current world positions before reload so every object spirals in from where it was
    const prevWorldPos = new Map<string, THREE.Vector3>();
    const tmp = new THREE.Vector3();
    this.bodies.forEach((b, id) => { b.rig.group.getWorldPosition(tmp); prevWorldPos.set(id, tmp.clone()); });
    this.entities.forEach((e, id) => { e.visual.group.getWorldPosition(tmp); prevWorldPos.set(id, tmp.clone()); });
    this.zipGates.forEach((g, id) => { g.group.getWorldPosition(tmp); prevWorldPos.set(id, tmp.clone()); });

    this.system.locationMeta.starCollapsed = true;
    this.system.locationMeta.starsilkEnabled = false;
    this.collapseElapsed = 0;
    this.destructionStats = { bodiesConsumed: 0, entitiesConsumed: 0, gatesConsumed: 0 };

    for (const b of this.system.bodies) {
      b.inhabitedLights = false;
      b.scarLevel = 1.0;
    }
    for (const g of this.system.locationMeta.zipGates) {
      g.state = 'unavailable';
    }
    void this.loadSystem(this.system).then(() => {
      this.initInfallTracks(prevWorldPos);
    });
    return true;
  }

  private initInfallTracks(prevWorldPos: Map<string, THREE.Vector3>): void {
    this.infallTracks.clear();
    const starCenter = this.system?.stars[0]?.position ? new THREE.Vector3(...this.system.stars[0].position) : new THREE.Vector3();
    const addTrack = (id: string, fallbackPos: THREE.Vector3, colorHex: number) => {
      const p = (prevWorldPos.get(id) || fallbackPos).clone().sub(starCenter);
      const r = Math.max(8, Math.hypot(p.x, p.z));
      const angle = Math.atan2(p.z, p.x);
      this.infallTracks.set(id, {
        r,
        angle,
        y: p.y,
        angularVel: 0.75 + hash1D(this.infallTracks.size + 1, 77) * 0.45,
        radialVel: Math.max(3.5, r / 9.5),
        consumed: false,
        colorHex,
      });
    };

    this.bodies.forEach((b, id) => {
      addTrack(id, b.rig.group.position, new THREE.Color(b.cfg.primaryColor).getHex());
    });
    this.zipGates.forEach((g, id) => {
      addTrack(id, g.group.position, 0x38bdf8);
    });
    this.entities.forEach((e, id) => {
      addTrack(id, e.visual.group.position, 0xff5a36);
    });
  }

  public restorePreCollapseCheckpoint(): LivingAllExtendedSystem | null {
    if (!this.preCollapseSnapshot) return null;
    const restored = JSON.parse(this.preCollapseSnapshot) as LivingAllExtendedSystem;
    this.preCollapseSnapshot = null;
    this.infallTracks.clear();
    this.collapseElapsed = 0;
    this.destructionStats = { bodiesConsumed: 0, entitiesConsumed: 0, gatesConsumed: 0 };
    void this.loadSystem(restored);
    return restored;
  }

  /**
   * Staged Star Knife sequence: Starsilk is pulled taut and withdrawn (anticipation), the star
   * convulses and dims (escalation), then the collapse, flash and a light front that reaches
   * near bodies before far ones (climax → aftermath). Returns false when not permitted.
   */
  public beginStarKnifeSequence(onCollapsed?: () => void): boolean {
    if (!this.system || this.system.isCanon || this.system.locationMeta?.starCollapsed || this.pendingCollapse) return false;
    const first = this.stars.values().next().value as { cfg: StarConfig; rig: StarVisualRig } | undefined;
    if (!first) return false;
    const origin = first.rig.group.getWorldPosition(new THREE.Vector3());
    const ev = this.events.publish({
      type: 'star_collapse',
      origin,
      energy: 1.6,
      radius: first.cfg.radius * 6,
      propagationSpeed: 45,
      color: '#d6ecff',
    });
    this.pendingCollapse = { event: ev, onCollapsed };
    return true;
  }

  public getEventBus(): SpatialEventBus {
    return this.events;
  }

  private stepEvents(dt: number): void {
    this.events.step(dt);
    this.trauma.step(dt);
    const now = this.events.now();

    // Pre-collapse: Starsilk withdrawn, star convulses and dims.
    if (this.pendingCollapse) {
      const ev = this.pendingCollapse.event;
      const lt = now - ev.t0;
      const rel = releaseTime(ev.envelope);
      const k = Math.min(1, lt / rel);
      this.ribbons.forEach((r) => r.setWithdrawn(k * k));
      this.stars.forEach((st) => {
        const convulse = 1 + Math.sin(lt * (18 + 40 * k)) * 0.035 * k - 0.08 * k * k;
        st.rig.group.scale.setScalar(convulse);
        st.rig.light.intensity = STAR_LIGHT_INTENSITY * (1 - 0.6 * k);
      });
      this.trauma.atLeast(0.25 * k);
      if (lt >= rel) {
        const done = this.pendingCollapse.onCollapsed;
        this.pendingCollapse = null;
        this.triggerStarKnifeCollapse();
        this.trauma.add(0.95);
        done?.();
      }
    }

    // Strongest live event drives the travelling light front and the global flash.
    let lead: SpatialEvent | null = null;
    let leadEnergy = 0;
    for (const e of this.events.active()) {
      this.trauma.atLeast(this.events.intensityAt(e, this.camera.position) * 0.7);
      const since = now - e.t0 - releaseTime(e.envelope);
      if (since < 0) continue;
      const strength = e.energy * Math.exp(-since / Math.max(0.3, e.envelope.aftermath * 0.35));
      if (strength > leadEnergy) {
        lead = e;
        leadEnergy = strength;
      }
    }
    if (lead) {
      const since = now - lead.t0 - releaseTime(lead.envelope);
      this.lightRig.setWave(lead.origin, this.events.frontRadius(lead), lead.radius * 0.5, lead.color, leadEnergy * 0.9);
      const climax = since < lead.envelope.climax ? 1 - since / lead.envelope.climax : 0;
      this.lightRig.setFlash(lead.color, climax * 0.35 * lead.energy);
    } else {
      this.lightRig.setWave(new THREE.Vector3(), 0, 0, 0x000000, 0);
      this.lightRig.setFlash(0x000000, 0);
    }
  }

  public hasPreCollapseCheckpoint(): boolean {
    return this.preCollapseSnapshot !== null;
  }

  public traverseEntityThroughGate(entityId: string, gateId: string): { ok: boolean; reason?: string } {
    const ent = this.entities.get(entityId);
    const gate = this.zipGates.get(gateId);
    if (!ent || !gate || !this.system?.locationMeta) {
      return { ok: false, reason: 'Entity or gate not found.' };
    }
    const res = traverseHookshotGate(gate.cfg, this.system.locationMeta.zipGates);
    if (!res.ok || !res.destinationGate) return { ok: false, reason: res.reason };

    gate.setState('traversal');
    this.events.publish({
      type: 'gate_traversal',
      origin: gate.group.getWorldPosition(new THREE.Vector3()),
      energy: 0.55,
      radius: 6,
      propagationSpeed: 30,
      color: '#7bf4ff',
    });
    const destRig = this.zipGates.get(res.destinationGate.id);
    destRig?.setState('traversal');

    const destPos = new THREE.Vector3();
    destRig?.group.getWorldPosition(destPos);
    ent.cfg.coordFrame = 'world';
    ent.cfg.parentId = undefined;
    ent.cfg.position = [destPos.x + 3.5, destPos.y, destPos.z + 3.5];
    ent.visual.group.position.set(...ent.cfg.position);
    return { ok: true };
  }

  public syncSystemConfigs(sys: StarSystemDefinition): void {
    this.system = sys as LivingAllExtendedSystem;
    for (const b of sys.bodies) {
      const runtime = this.bodies.get(b.id);
      if (runtime) {
        runtime.cfg = b;
        runtime.rig.applyConfig(b);
      }
    }
    for (const e of sys.entities) {
      const runtime = this.entities.get(e.id);
      if (runtime) {
        runtime.cfg = e;
        runtime.visual.group.visible = e.visible;
        runtime.visual.group.scale.setScalar(e.scale);
        if (e.coordFrame === 'world' || e.coordFrame === 'parent-local') {
          runtime.visual.group.position.set(...e.position);
          runtime.visual.group.rotation.set(
            THREE.MathUtils.degToRad(e.rotationDeg[0]),
            THREE.MathUtils.degToRad(e.rotationDeg[1]),
            THREE.MathUtils.degToRad(e.rotationDeg[2]),
          );
        }
      }
    }
  }

  public selectObject(id: string | null): void {
    this.selectedId = id;
    if (!this.editMode || !id) {
      this.transformControls.detach();
      this.transformControls.getHelper().visible = false;
      return;
    }
    const obj =
      this.stars.get(id)?.rig.group ||
      this.bodies.get(id)?.rig.group ||
      this.entities.get(id)?.visual.group ||
      this.zipGates.get(id)?.group;
    if (obj) {
      this.transformControls.attach(obj);
      this.transformControls.getHelper().visible = true;
    }
  }

  /** Radius of a focusable object (for fly-to distance and surface clamp). */
  private focusRadius(id: string): number {
    return (
      this.stars.get(id)?.cfg.radius ??
      this.bodies.get(id)?.cfg.radius ??
      (this.entities.get(id) ? 1.6 * (this.entities.get(id)!.cfg.scale || 1) : undefined) ??
      (this.blackHoleRadii.get(id) ?? 2)
    );
  }

  /** Fly to and keep following an object (double-tap / double-click). */
  public focusObject(id: string | null): void {
    if (!id) {
      this.followId = null;
      this.flyTo = null;
      this.controls.minDistance = 0.3;
      return;
    }
    const pos = new THREE.Vector3();
    if (!this.resolveWorldPosition(id, pos)) return;
    const r = this.focusRadius(id);
    const dir = this.camera.position.clone().sub(this.controls.target);
    if (dir.lengthSq() < 1e-6) dir.set(0, 0.4, 1);
    dir.normalize();
    this.cameraDirector.state.anchorId = null;
    this.cameraDirector.state.aimId = null;
    this.followId = id;
    this.flyTo = {
      fromPos: this.camera.position.clone(),
      fromTarget: this.controls.target.clone(),
      offset: dir.multiplyScalar(r * 3.6 + 2),
      t: 0,
    };
  }

  private stepFollowAndFly(dt: number): void {
    if (!this.followId) {
      this.lastFollowPos = null;
      return;
    }
    const pos = new THREE.Vector3();
    if (!this.resolveWorldPosition(this.followId, pos)) {
      this.followId = null;
      return;
    }
    const r = this.focusRadius(this.followId);
    if (this.flyTo) {
      this.flyTo.t = Math.min(1, this.flyTo.t + dt / 1.4);
      const e = this.flyTo.t * this.flyTo.t * (3 - 2 * this.flyTo.t);
      this.controls.target.lerpVectors(this.flyTo.fromTarget, pos, e);
      this.camera.position.lerpVectors(this.flyTo.fromPos, pos.clone().add(this.flyTo.offset), e);
      if (this.flyTo.t >= 1) this.flyTo = null;
    } else if (this.lastFollowPos) {
      const delta = pos.clone().sub(this.lastFollowPos);
      this.camera.position.add(delta);
      this.controls.target.add(delta);
    }
    this.lastFollowPos = (this.lastFollowPos ?? new THREE.Vector3()).copy(pos);
    this.controls.minDistance = this.controls.target.distanceTo(pos) < r * 0.5 ? r * 1.015 + 0.1 : 0.3;
  }

  /** Picks the focusable object under a canvas point. */
  private pickFocusAt(x: number, y: number): string | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.canvasNdc(x, y), this.camera);
    let best: { id: string; d: number } | null = null;
    const test = (id: string, obj: THREE.Object3D) => {
      const hit = ray.intersectObject(obj, true)[0];
      if (hit && (!best || hit.distance < best.d)) best = { id, d: hit.distance };
    };
    this.stars.forEach((s, id) => test(id, s.rig.group));
    this.bodies.forEach((b, id) => test(id, b.rig.group));
    this.entities.forEach((e, id) => test(id, e.visual.group));
    this.blackHoles.forEach((b, id) => test(id, b.group));
    return (best as { id: string } | null)?.id ?? null;
  }

  public resolveWorldPosition = (id: string, out: THREE.Vector3): boolean => {
    const obj =
      this.stars.get(id)?.rig.group ||
      this.blackHoles.get(id)?.group ||
      this.bodies.get(id)?.rig.group ||
      this.entities.get(id)?.visual.group ||
      this.zipGates.get(id)?.group;
    if (!obj) return false;
    obj.getWorldPosition(out);
    return true;
  };

  public update(dt: number): void {
    // Count draw calls for the whole frame (bloom/grade passes included), not just the last pass.
    this.renderer.info.autoReset = false;
    this.renderer.info.reset();
    const stepDt = this.isPlaying ? dt * this.simSpeed : 0;
    this.simTime += stepDt;

    if (this.system) {
      this.scenarioDirector.step(this.simTime, this.system, {
        onTriggerEffect: (targetId, enabled, intensity) => {
          const ent = this.entities.get(targetId);
          if (ent) {
            ent.cfg.effectEnabled = enabled;
            ent.cfg.effectIntensity = intensity;
          }
        },
        onMutatePlanet: (targetId, delta) => {
          const b = this.bodies.get(targetId);
          if (b) {
            b.cfg.scarLevel = Math.min(1, b.cfg.scarLevel + delta);
            b.rig.applyConfig(b.cfg);
          }
        },
        onPlayCameraSequence: (seqId) => {
          const seq = this.system?.sequences.find((s) => s.id === seqId);
          if (seq) this.cameraDirector.playSequence(seq);
        },
      });
    }

    this.updateOrbitsAndAttachments(stepDt);

    const primaryStarPos = new THREE.Vector3();
    const firstStar = this.stars.values().next().value;
    if (firstStar) primaryStarPos.copy(firstStar.rig.group.position);

    if (!this.system?.locationMeta?.starCollapsed) this.recordDeaths(stepDt);
    this.stars.forEach((s, id) => {
      s.rig.update(this.simTime);
      this.ribbons.get(id)?.update(this.simTime, s.rig.group.position);
    });
    this.blackHoles.forEach((bh) => bh.update(this.simTime, dt));
    this.zipGates.forEach((g) => g.update(this.simTime));
    this.bodies.forEach((b) => b.rig.update(stepDt, this.simTime, primaryStarPos));

    const collapsed = Boolean(this.system?.locationMeta?.starCollapsed);
    if (collapsed) {
      this.collapseElapsed += dt;
      this.stepGravitationalDestruction(dt);
    }
    const tmpOrigin = new THREE.Vector3();
    this.entities.forEach((ent) => {
      if (!collapsed) ent.visual.animator?.update(stepDt);
      updateEmissiveActivity(
        ent.visual.emissiveChannels,
        collapsed ? 0 : ent.cfg.effectEnabled ? 0.35 + 0.65 * Math.min(1, ent.cfg.effectIntensity) : 0.2,
        this.simTime,
      );
      ent.visual.group.getWorldPosition(tmpOrigin);
      ent.effect.update(
        dt,
        this.simTime,
        tmpOrigin,
        !collapsed && ent.cfg.effectEnabled && ent.cfg.visible,
        ent.cfg.effectIntensity,
        ent.cfg.effectReach,
        ent.cfg.effectColor,
      );
    });

    this.syncLightRig(collapsed);
    this.syncEnvironmentField(collapsed);
    if (!collapsed) this.recordPlanetaryMemory(stepDt);
    this.cameraDirector.update(dt, this.camera, this.controls.target, this.resolveWorldPosition);
    this.stepFollowAndFly(dt);
    this.controls.update();
    if (this.placementMarker.visible) {
      // Keep the placement ring a constant on-screen size at any zoom.
      this.placementMarker.scale.setScalar(Math.max(0.2, this.camera.position.distanceTo(this.placementMarker.position) * 0.025));
    }

    this.stepEvents(dt);
    this.updateLenses();
    this.updateTraffic();

    // Cause & Consequence: band-limited trauma applied for this frame only (no drift).
    this.trauma.reducedMotion = prefersReducedMotion();
    this.trauma.apply(this.camera);
    if (this.renderProfile === 'low_resource') {
      this.renderer.render(this.scene, this.camera);
    } else {
      this.cinematicGradePass.uniforms.uTime.value = this.simTime;
      this.composer.render();
    }
    this.trauma.restore(this.camera);

    (window as unknown as Record<string, unknown>).__WORLDBUILDER_DEBUG__ = {
      systemId: this.system?.id ?? null,
      editMode: this.editMode,
      starCollapsed: collapsed,
      collapseElapsed: Number(this.collapseElapsed.toFixed(2)),
      destructionStats: {
        ...this.destructionStats,
        totalDestroyed:
          this.destructionStats.bodiesConsumed +
          this.destructionStats.entitiesConsumed +
          this.destructionStats.gatesConsumed,
      },
      zipGates: this.zipGates.size,
      renderProfile: this.renderProfile,
      animationLod: this.animationLod,
      animatedEntityCount: Array.from(this.entities.values()).filter((e) => Boolean(e.visual.animator)).length,
      simTime: Number(this.simTime.toFixed(2)),
      stars: this.stars.size,
      bodies: this.bodies.size,
      entities: this.entities.size,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
    };
  }

  private stepGravitationalDestruction(dt: number): void {
    const bh = this.blackHoles.values().next().value as BlackHoleRig | undefined;
    const starRadius = this.system?.stars[0]?.radius ?? 10;
    const horizonR = starRadius * 1.05;
    const bhCenter = bh ? bh.group.position : new THREE.Vector3();

    const advanceTrack = (
      id: string,
      obj: THREE.Object3D,
      baseScale: number,
      onConsume: () => void,
    ) => {
      const tr = this.infallTracks.get(id);
      if (!tr || tr.consumed) return;
      // Accelerating spiral infall
      tr.radialVel += dt * (4.5 + (starRadius * 3.5) / Math.max(2, tr.r));
      tr.angularVel += dt * (1.2 + (starRadius * 1.8) / Math.max(2, tr.r));
      tr.r = Math.max(0, tr.r - tr.radialVel * dt);
      tr.angle += tr.angularVel * dt;
      tr.y *= Math.max(0, 1 - dt * 1.2);

      obj.position.set(
        bhCenter.x + Math.cos(tr.angle) * tr.r,
        bhCenter.y + tr.y,
        bhCenter.z + Math.sin(tr.angle) * tr.r,
      );
      obj.lookAt(bhCenter);

      // Tidal spaghettification stretch near the horizon
      if (tr.r < horizonR * 3.4) {
        const stretch = 1 + (1 - tr.r / (horizonR * 3.4)) * 2.6;
        const squash = Math.max(0.25, 1 / Math.sqrt(stretch));
        obj.scale.set(baseScale * squash, baseScale * squash, baseScale * stretch);
      }

      if (tr.r <= horizonR) {
        tr.consumed = true;
        obj.visible = false;
        bh?.absorbDebrisBurst(obj.position, tr.colorHex);
        onConsume();
      }
    };

    this.bodies.forEach((b, id) => {
      b.orbitLine.visible = false;
      advanceTrack(id, b.rig.group, 1, () => {
        this.destructionStats.bodiesConsumed++;
      });
    });
    this.zipGates.forEach((g, id) => {
      advanceTrack(id, g.group, g.cfg.scale, () => {
        this.destructionStats.gatesConsumed++;
      });
    });
    this.entities.forEach((e, id) => {
      advanceTrack(id, e.visual.group, e.cfg.scale, () => {
        this.destructionStats.entitiesConsumed++;
      });
    });
  }

  private updateOrbitsAndAttachments(_stepDt: number): void {
    const parentPos = new THREE.Vector3();
    const collapsed = Boolean(this.system?.locationMeta?.starCollapsed);
    if (collapsed) return; // Gravitational infall takes over all orbital transforms

    for (const kind of ['planet', 'moon'] as const) {
      this.bodies.forEach((b) => {
        if (b.cfg.kind !== kind) return;
        if (!this.resolveWorldPosition(b.cfg.orbit.parentId, parentPos)) parentPos.set(0, 0, 0);
        const pt = evaluateEllipticalOrbitPoint(b.cfg.orbit, this.simTime);
        b.rig.group.position.set(parentPos.x + pt.x, parentPos.y + pt.y, parentPos.z + pt.z);
        b.orbitLine.position.copy(parentPos);
      });
    }

    this.zipGates.forEach((g) => {
      if (g.cfg.parentId && this.resolveWorldPosition(g.cfg.parentId, parentPos)) {
        g.group.position.set(
          parentPos.x + g.cfg.position[0],
          parentPos.y + g.cfg.position[1],
          parentPos.z + g.cfg.position[2],
        );
      }
    });

    if (collapsed) return; // Halted civilization/orbital activity on collapse

    this.entities.forEach((ent) => {
      const c = ent.cfg;
      if (c.coordFrame === 'orbital' && c.parentId && this.resolveWorldPosition(c.parentId, parentPos)) {
        const r = c.orbitalRadius ?? 10;
        const angle = (c.orbitalPhase ?? 0) + this.simTime * (c.orbitalSpeed ?? 0.25);
        ent.visual.group.position.set(
          parentPos.x + Math.cos(angle) * r,
          parentPos.y + (c.position[1] || 0),
          parentPos.z + Math.sin(angle) * r,
        );
        ent.visual.group.lookAt(parentPos);
      } else if (c.coordFrame === 'surface-latlon' && c.parentId) {
        const body = this.bodies.get(c.parentId);
        if (body) {
          const lat = THREE.MathUtils.degToRad(c.position[0]);
          const lon = THREE.MathUtils.degToRad(c.position[1]) + body.rig.surfaceMesh.rotation.y;
          const alt = body.cfg.radius + (c.position[2] || 0.6);
          body.rig.group.getWorldPosition(parentPos);
          ent.visual.group.position.set(
            parentPos.x + alt * Math.cos(lat) * Math.cos(lon),
            parentPos.y + alt * Math.sin(lat),
            parentPos.z + alt * Math.cos(lat) * Math.sin(lon),
          );
          ent.visual.group.lookAt(parentPos);
        }
      } else if (c.coordFrame === 'parent-local' && c.parentId && this.resolveWorldPosition(c.parentId, parentPos)) {
        ent.visual.group.position.set(
          parentPos.x + c.position[0],
          parentPos.y + c.position[1],
          parentPos.z + c.position[2],
        );
      }
    });
  }

  public capturePng(): void {
    this.renderer.render(this.scene, this.camera);
    this.renderer.domElement.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${this.system?.id || 'starsilk-scene'}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  }

  public addZipGate(gate: ZipGateConfig): void {
    if (!this.system) return;
    if (!this.system.locationMeta) {
      this.system.locationMeta = {
        schema: 'starsilk-location/1',
        locationScale: 'orbital_region',
        starsilkEnabled: true,
        starCollapsed: false,
        zipGates: [],
        embeddedAssets: [],
      };
    }
    this.system.locationMeta.zipGates.push(gate);
    const rig = createZipGateRig(gate);
    this.scene.add(rig.group);
    this.zipGates.set(gate.id, rig);
  }

  public clearSystem(): void {
    this.followId = null;
    this.flyTo = null;
    this.transformControls.detach();
    this.infallTracks.clear();
    this.collapseElapsed = 0;
    this.stars.forEach((s) => { this.scene.remove(s.rig.group); s.rig.dispose(); });
    this.stars.clear();
    this.ribbons.forEach((r) => { this.scene.remove(r.group); r.dispose(); });
    this.ribbons.clear();
    this.bodyPopulation.clear();
    this.blackHoles.forEach((b) => { this.scene.remove(b.group); b.dispose(); });
    this.blackHoles.clear();
    this.blackHoleRadii.clear();
    this.zipGates.forEach((g) => { this.scene.remove(g.group); g.dispose(); });
    this.zipGates.clear();
    this.bodies.forEach((b) => {
      this.scene.remove(b.rig.group, b.orbitLine);
      b.rig.dispose();
      b.orbitLine.geometry.dispose();
      (b.orbitLine.material as THREE.Material).dispose();
    });
    this.bodies.clear();
    this.entities.forEach((e) => {
      this.scene.remove(e.visual.group, e.effect.worldGroup);
      e.visual.dispose();
      e.effect.dispose();
    });
    this.entities.clear();
  }

  public dispose(): void {
    this.traffic.dispose();
    this.disposeInput?.();
    this.disposeInput = null;
    this.setAnnotationOverlays([]);
    this.strokePreview.geometry.dispose();
    (this.strokePreview.material as THREE.Material).dispose();
    this.placementMarker.geometry.dispose();
    (this.placementMarker.material as THREE.Material).dispose();
    this.clearSystem();
    this.envRenderTarget.dispose();
    this.nebulaDome.geometry.dispose();
    (this.nebulaDome.material as THREE.Material).dispose();
    this.composer.dispose();
    this.gridHelper.geometry.dispose();
    (this.gridHelper.material as THREE.Material).dispose();
    this.starfield.geometry.dispose();
    (this.starfield.material as THREE.Material).dispose();
    this.transformControls.dispose();
    this.controls.dispose();
    this.renderer.dispose();
  }
}
