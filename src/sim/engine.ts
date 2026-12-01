import {
  ArcRange,
  CROSS_SECTION_POINTS,
  CompletionStatus,
  CompletionThresholds,
  DEFAULT_COMPLETION_THRESHOLDS,
  EngineSnapshot,
  MaterialAccounting,
  MaterialPacket,
  PLANET_ANGULAR_VELOCITY,
  RINGTHROAT_PLANET_ANGLE,
  RING_ANGULAR_VELOCITY,
  SEGMENT_COUNT,
  ScenarioId,
  SegmentProfile,
  SegmentState,
} from './types';
import { createMulberry32, fbm1D } from './prng';
import {
  DrakkenCampaignState,
  RINGTHROAT_ANCHOR_TIME,
  cloneCampaignState,
  createInitialCampaignState,
  stepCampaignState,
} from './forceComposition';

const MAX_SUBSTEP = 0.05;
const KEYFRAME_INTERVAL = 1.5;
const MAX_KEYFRAMES = 240;

const FEED_RATE = 85.0; // units per sim-second from Gorevault to Ringthroat queue
const LAUNCH_INTERVAL = 0.21; // sim-seconds between Ringthroat packet launches
const MIN_PACKET_MASS = 14.0;
const MAX_PACKET_MASS = 22.0;

function cloneSegment(seg: SegmentState): SegmentState {
  return {
    ...seg,
    profile: {
      ...seg.profile,
      ridgeNoise: [...seg.profile.ridgeNoise],
    },
  };
}

function cloneSnapshot(snap: EngineSnapshot): EngineSnapshot {
  return {
    ...snap,
    packets: snap.packets.map((p) => ({ ...p })),
    segments: snap.segments.map(cloneSegment),
    campaign: cloneCampaignState(snap.campaign),
  };
}

export class OrbitalConstructionEngine {
  public scenario: ScenarioId = 'standard';
  public seed = 303;
  public timeElapsed = 0;
  public feedstockCut = false;

  public planetRotationAngle = 0;
  public ringRotationAngle = 0;

  public preparedFeedstock = 0;
  public queuedMaterial = 0;
  public initialTotalMass = 0;

  public segments: SegmentState[] = [];
  public packets: MaterialPacket[] = [];
  public campaign: DrakkenCampaignState = createInitialCampaignState();

  private nextPacketId = 1;
  private launchCooldown = 0;
  private rng: () => number = createMulberry32(303);

  private keyframes: EngineSnapshot[] = [];
  private lastKeyframeTime = -Infinity;

  constructor(scenario: ScenarioId = 'standard', seed = 303) {
    this.reset(scenario, seed);
  }

  public reset(scenario: ScenarioId = this.scenario, seed = this.seed): void {
    this.scenario = scenario;
    this.seed = seed;
    this.rng = createMulberry32(seed);
    this.timeElapsed = 0;
    this.feedstockCut = false;
    this.planetRotationAngle = 0;
    this.ringRotationAngle = 0;
    this.queuedMaterial = 0;
    this.packets = [];
    this.nextPacketId = 1;
    this.launchCooldown = 0;

    const segAngle = (Math.PI * 2) / SEGMENT_COUNT;
    this.segments = [];
    let totalTargetMass = 0;

    for (let i = 0; i < SEGMENT_COUNT; i++) {
      const angleStart = i * segAngle;
      const angleEnd = (i + 1) * segAngle;
      const angleMid = angleStart + segAngle * 0.5;
      const targetMass = 92 + this.rng() * 16; // 92..108
      totalTargetMass += targetMass;

      const ridgeNoise: number[] = [];
      for (let k = 0; k < CROSS_SECTION_POINTS; k++) {
        const theta = (k / CROSS_SECTION_POINTS) * Math.PI * 2;
        const n = fbm1D(i * 0.65 + Math.cos(theta) * 1.4 + Math.sin(theta) * 1.4, 3, seed + i * 31);
        ridgeNoise.push(0.72 + n * 0.56); // irregular non-torus profile
      }

      const profile: SegmentProfile = {
        widthFactor: 0.82 + this.rng() * 0.43,
        thicknessFactor: 0.78 + this.rng() * 0.5,
        asymmetry: (this.rng() - 0.5) * 0.5,
        ridgeNoise,
        ashBandOffset: this.rng() * Math.PI * 2,
        fractureSeed: Math.floor(this.rng() * 100000),
      };

      this.segments.push({
        index: i,
        angleStart,
        angleEnd,
        angleMid,
        targetMass,
        looseMass: 0,
        shapedMass: 0,
        connectedMass: 0,
        stabilizedMass: 0,
        materialInventory: 0,
        coverage: 0,
        continuity: 0,
        integrity: 0,
        coolingState: 0,
        surfaceCooling: 0,
        coreCooling: 0,
        seamLeftClosed: false,
        seamRightClosed: false,
        hasStabilizationRibs: false,
        profile,
      });
    }

    const feedstockMultiplier = scenario === 'standard' ? 1.08 : 0.46;
    this.preparedFeedstock = totalTargetMass * feedstockMultiplier;
    this.initialTotalMass = this.preparedFeedstock;

    this.campaign = createInitialCampaignState();

    this.keyframes = [];
    this.lastKeyframeTime = -Infinity;
    this.recordKeyframe(true);
  }

  public setFeedstockCut(cut: boolean): void {
    this.feedstockCut = cut;
  }

  public isRingthroatAnchored(): boolean {
    const rt = this.campaign.units.find((u) => u.id === '029_ringthroat');
    if (rt && (rt.activityState === 'active' || rt.activityState === 'departing')) {
      return true;
    }
    return this.timeElapsed >= RINGTHROAT_ANCHOR_TIME;
  }

  public step(dt: number): void {
    if (dt <= 0) return;
    let remaining = dt;
    while (remaining > 0) {
      const sub = Math.min(remaining, MAX_SUBSTEP);
      this.stepInternal(sub);
      remaining -= sub;
    }

    // Advance 15-strain multi-body Drakken Force Composition campaign
    let closedSeams = 0;
    for (const seg of this.segments) {
      if (seg.seamRightClosed) closedSeams++;
    }
    const ringCompletionRatio = closedSeams / SEGMENT_COUNT;
    const preparedRatio =
      this.initialTotalMass > 0 ? this.preparedFeedstock / this.initialTotalMass : 0;

    stepCampaignState(
      this.campaign,
      dt,
      this.timeElapsed,
      ringCompletionRatio,
      preparedRatio,
      this.packets.length,
      this.planetRotationAngle,
    );

    if (this.timeElapsed - this.lastKeyframeTime >= KEYFRAME_INTERVAL) {
      this.recordKeyframe(false);
    }
  }

  private stepInternal(dt: number): void {
    this.timeElapsed += dt;

    // Independent dual rotation
    this.planetRotationAngle = (this.planetRotationAngle + PLANET_ANGULAR_VELOCITY * dt) % (Math.PI * 2);
    this.ringRotationAngle = (this.ringRotationAngle + RING_ANGULAR_VELOCITY * dt) % (Math.PI * 2);

    // Stage 1 -> 2: Gorevault prepared feedstock -> Ringthroat queued material (gated until Ringthroat arrives)
    const ringthroatArrived = this.timeElapsed >= RINGTHROAT_ANCHOR_TIME;
    if (ringthroatArrived && !this.feedstockCut && this.preparedFeedstock > 0) {
      const queueCap = 45.0;
      const room = Math.max(0, queueCap - this.queuedMaterial);
      const transfer = Math.min(this.preparedFeedstock, FEED_RATE * dt, room);
      if (transfer > 0) {
        this.preparedFeedstock -= transfer;
        this.queuedMaterial += transfer;
      }
    }

    // Stage 2 -> 3: Ringthroat launches discrete material packets into atmospheric transit
    this.launchCooldown -= dt;
    const canLaunchNormal = ringthroatArrived && this.queuedMaterial >= MIN_PACKET_MASS;
    const canLaunchRemainder =
      ringthroatArrived &&
      (this.feedstockCut || this.preparedFeedstock <= 1e-9) &&
      this.queuedMaterial > 1e-6;

    if (this.launchCooldown <= 0 && (canLaunchNormal || canLaunchRemainder)) {
      const targetSeg = this.selectNextTargetSegment();
      if (targetSeg !== null) {
        const desired = MIN_PACKET_MASS + this.rng() * (MAX_PACKET_MASS - MIN_PACKET_MASS);
        const packetMass = canLaunchNormal
          ? Math.min(this.queuedMaterial, desired)
          : this.queuedMaterial;

        this.queuedMaterial -= packetMass;
        const lane = ((this.nextPacketId - 1) % 3) as 0 | 1 | 2;
        this.packets.push({
          id: this.nextPacketId++,
          mass: packetMass,
          stage: 'atmospheric',
          progress: 0,
          targetSegment: targetSeg,
          lane,
          launchPlanetAngle: this.planetRotationAngle + RINGTHROAT_PLANET_ANGLE,
          heat: 0.92,
        });
        this.launchCooldown = LAUNCH_INTERVAL;
      }
    }

    // Stage 3 -> 4: Advance packets through stationary throat & orbital maw vomit into looseOrbitalMaterial
    const activePackets: MaterialPacket[] = [];
    for (const pkt of this.packets) {
      const speed = pkt.stage === 'atmospheric' ? 0.72 : 0.68;
      pkt.progress += speed * dt;
      if (pkt.progress >= 0.65 && pkt.stage === 'atmospheric') {
        pkt.stage = 'orbital_insertion';
      }
      pkt.heat = Math.max(0.45, 0.92 - pkt.progress * 0.4);

      if (pkt.progress >= 1.0) {
        this.segments[pkt.targetSegment].looseMass += pkt.mass;
      } else {
        activePackets.push(pkt);
      }
    }
    this.packets = activePackets;

    // Stage 4 -> 5: Spin-shaping & compression (looseOrbitalMaterial -> shapedArcMaterial)
    for (const seg of this.segments) {
      if (seg.looseMass > 0) {
        const shapeRate = 18.0 + seg.looseMass * 0.35;
        const transfer = Math.min(seg.looseMass, shapeRate * dt);
        seg.looseMass -= transfer;
        seg.shapedMass += transfer;
      }

      const totalMass = seg.looseMass + seg.shapedMass + seg.connectedMass + seg.stabilizedMass;
      const solidMass = seg.shapedMass + seg.connectedMass + seg.stabilizedMass;
      seg.materialInventory = Math.min(1.5, totalMass / seg.targetMass);

      // Coverage grows strictly with shaped/connected/stabilized material transferred into this segment
      const targetCoverage = Math.min(1, solidMass / (seg.targetMass * 0.85));
      if (targetCoverage > seg.coverage) {
        seg.coverage = Math.min(targetCoverage, seg.coverage + 0.65 * dt);
      }

      // Integrity builds as material is compressed & shaped
      if (solidMass > 0) {
        const pressureCap = Math.min(1, solidMass / (seg.targetMass * 0.86));
        const integrityRate = 0.16 * pressureCap;
        seg.integrity = Math.min(pressureCap, seg.integrity + integrityRate * dt);
      }
    }

    // Stage 5 -> 6: Seam welding & continuity (shapedArcMaterial -> connectedBand)
    for (let i = 0; i < SEGMENT_COUNT; i++) {
      const seg = this.segments[i];
      const next = this.segments[(i + 1) % SEGMENT_COUNT];

      const segSolid = seg.shapedMass + seg.connectedMass + seg.stabilizedMass;
      const nextSolid = next.shapedMass + next.connectedMass + next.stabilizedMass;

      const segReady = segSolid >= seg.targetMass * 0.45 && seg.coverage >= 0.82;
      const nextReady = nextSolid >= next.targetMass * 0.45 && next.coverage >= 0.82;

      if (segReady && nextReady) {
        seg.seamRightClosed = true;
        next.seamLeftClosed = true;
      }
    }

    for (const seg of this.segments) {
      const closedCount = (seg.seamLeftClosed ? 1 : 0) + (seg.seamRightClosed ? 1 : 0);
      const targetContinuity = closedCount === 2 ? 1.0 : closedCount === 1 ? 0.55 : seg.coverage * 0.25;
      if (targetContinuity > seg.continuity) {
        seg.continuity = Math.min(targetContinuity, seg.continuity + 0.45 * dt);
      }

      // Transfer shapedMass -> connectedMass when at least one seam is welded and continuity is rising
      if (closedCount >= 1 && seg.shapedMass > 0) {
        const connectRate = closedCount === 2 ? 42.0 : 22.0;
        const transfer = Math.min(seg.shapedMass, connectRate * dt);
        seg.shapedMass -= transfer;
        seg.connectedMass += transfer;
      }
    }

    // Stage 6 -> 7: Cooling & stabilization (connectedBand -> stabilizedBloodRing)
    for (const seg of this.segments) {
      const solidMass = seg.shapedMass + seg.connectedMass + seg.stabilizedMass;
      if (solidMass <= 1e-6) continue;

      // Outer glaze cools faster than dense inner core
      const surfRate = 0.11;
      const coreRate = 0.052;
      seg.surfaceCooling = Math.min(1, seg.surfaceCooling + surfRate * dt);
      seg.coreCooling = Math.min(1, seg.coreCooling + coreRate * dt);
      seg.coolingState = 0.55 * seg.surfaceCooling + 0.45 * seg.coreCooling;

      // Stabilization ribs engage once integrity & continuity are established
      if (seg.integrity >= 0.65 && seg.continuity >= 0.55) {
        seg.hasStabilizationRibs = true;
      }

      if (
        seg.connectedMass > 0 &&
        seg.continuity >= 0.85 &&
        seg.integrity >= 0.80 &&
        seg.coolingState >= 0.72
      ) {
        const stabRate = 36.0;
        const transfer = Math.min(seg.connectedMass, stabRate * dt);
        seg.connectedMass -= transfer;
        seg.stabilizedMass += transfer;
      }
    }
  }

  private selectNextTargetSegment(): number | null {
    // Surface-anchored Ringthroat rotates at planetRotationAngle while ring rotates at ringRotationAngle.
    // Three.js rotation.y = +theta maps local angle `a` to worldAngle = `a - theta`.
    // Matching segLocalAngle - ringRotationAngle === -planetRotationAngle gives mawLocalAngle = ringRotationAngle - planetRotationAngle.
    const tau = Math.PI * 2;
    const mawLocalAngle = (((this.ringRotationAngle - this.planetRotationAngle) % tau) + tau) % tau;
    const mawIndex = Math.floor((mawLocalAngle / tau) * SEGMENT_COUNT) % SEGMENT_COUNT;

    // Sweep backward (0 -> 71 -> 70 -> ... -> 1) as planet outpaces ring
    for (let offset = 0; offset < SEGMENT_COUNT; offset++) {
      const idx = (mawIndex - offset + SEGMENT_COUNT) % SEGMENT_COUNT;
      const seg = this.segments[idx];
      const inFlightMass = this.packets
        .filter((p) => p.targetSegment === idx)
        .reduce((acc, p) => acc + p.mass, 0);
      const currentTotal =
        seg.looseMass + seg.shapedMass + seg.connectedMass + seg.stabilizedMass + inFlightMass;

      if (currentTotal < seg.targetMass * 0.98) {
        return idx;
      }
    }

    // If all segments are near targetMass, distribute surplus to lowest-inventory segment
    let lowestIdx = mawIndex;
    let lowestRatio = Infinity;
    for (const seg of this.segments) {
      const total = seg.looseMass + seg.shapedMass + seg.connectedMass + seg.stabilizedMass;
      const ratio = total / seg.targetMass;
      if (ratio < lowestRatio) {
        lowestRatio = ratio;
        lowestIdx = seg.index;
      }
    }
    return lowestIdx;
  }

  public getMaterialAccounting(): MaterialAccounting {
    let atmosphericTransit = 0;
    for (const p of this.packets) {
      atmosphericTransit += p.mass;
    }

    let looseOrbitalMaterial = 0;
    let shapedArcMaterial = 0;
    let connectedBand = 0;
    let stabilizedBloodRing = 0;

    for (const seg of this.segments) {
      looseOrbitalMaterial += seg.looseMass;
      shapedArcMaterial += seg.shapedMass;
      connectedBand += seg.connectedMass;
      stabilizedBloodRing += seg.stabilizedMass;
    }

    const accountedTotalMass =
      this.preparedFeedstock +
      this.queuedMaterial +
      atmosphericTransit +
      looseOrbitalMaterial +
      shapedArcMaterial +
      connectedBand +
      stabilizedBloodRing;

    return {
      preparedFeedstock: this.preparedFeedstock,
      queuedMaterial: this.queuedMaterial,
      atmosphericTransit,
      looseOrbitalMaterial,
      shapedArcMaterial,
      connectedBand,
      stabilizedBloodRing,
      initialTotalMass: this.initialTotalMass,
      accountedTotalMass,
      conservationError: Math.abs(accountedTotalMass - this.initialTotalMass),
    };
  }

  public getIncompleteArcs(): ArcRange[] {
    const hasSolid = (s: SegmentState) =>
      s.shapedMass + s.connectedMass + s.stabilizedMass + s.looseMass > 0.5;

    const visited = new Array<boolean>(SEGMENT_COUNT).fill(false);
    const arcs: ArcRange[] = [];
    let arcId = 1;

    for (let i = 0; i < SEGMENT_COUNT; i++) {
      if (!hasSolid(this.segments[i]) || visited[i]) continue;

      // Walk backward to find arc start if not a full loop
      let start = i;
      let steps = 0;
      while (
        steps < SEGMENT_COUNT &&
        this.segments[start].seamLeftClosed &&
        hasSolid(this.segments[(start - 1 + SEGMENT_COUNT) % SEGMENT_COUNT])
      ) {
        start = (start - 1 + SEGMENT_COUNT) % SEGMENT_COUNT;
        steps++;
        if (start === i) break;
      }

      const indices: number[] = [];
      let curr = start;
      let isClosedLoop = false;

      for (let k = 0; k < SEGMENT_COUNT; k++) {
        if (visited[curr]) break;
        visited[curr] = true;
        indices.push(curr);
        const next = (curr + 1) % SEGMENT_COUNT;
        if (this.segments[curr].seamRightClosed && hasSolid(this.segments[next])) {
          if (next === start) {
            isClosedLoop = true;
            break;
          }
          curr = next;
        } else {
          break;
        }
      }

      if (!isClosedLoop && indices.length > 0) {
        let sumCov = 0;
        let sumInt = 0;
        let sumCool = 0;
        for (const idx of indices) {
          sumCov += this.segments[idx].coverage;
          sumInt += this.segments[idx].integrity;
          sumCool += this.segments[idx].coolingState;
        }
        arcs.push({
          id: arcId++,
          startIndex: indices[0],
          endIndex: indices[indices.length - 1],
          segmentIndices: indices,
          meanCoverage: sumCov / indices.length,
          meanIntegrity: sumInt / indices.length,
          meanCooling: sumCool / indices.length,
          isClosedLoop: false,
        });
      }
    }

    return arcs;
  }

  public getCompletionStatus(
    thresholds: CompletionThresholds = DEFAULT_COMPLETION_THRESHOLDS,
  ): CompletionStatus {
    let sumInv = 0;
    let sumCov = 0;
    let sumCont = 0;
    let sumInt = 0;
    let sumCool = 0;
    let closedSeamsCount = 0;

    let allInvOk = true;
    let allCovOk = true;
    let allContOk = true;
    let allIntOk = true;
    let allCoolOk = true;

    for (const seg of this.segments) {
      sumInv += seg.materialInventory;
      sumCov += seg.coverage;
      sumCont += seg.continuity;
      sumInt += seg.integrity;
      sumCool += seg.coolingState;
      if (seg.seamRightClosed) closedSeamsCount++;

      if (seg.materialInventory < thresholds.minMaterialInventory) allInvOk = false;
      if (seg.coverage < thresholds.minCoverage) allCovOk = false;
      if (seg.continuity < thresholds.minContinuity) allContOk = false;
      if (seg.integrity < thresholds.minIntegrity) allIntOk = false;
      if (seg.coolingState < thresholds.minCooling) allCoolOk = false;
    }

    const incompleteArcCount = this.getIncompleteArcs().length;
    const failureReasons: string[] = [];

    if (!allInvOk) failureReasons.push('Insufficient modeled material inventory in one or more segments');
    if (!allCovOk) failureReasons.push('Angular coverage incomplete');
    if (closedSeamsCount < SEGMENT_COUNT) {
      failureReasons.push(`${SEGMENT_COUNT - closedSeamsCount} of ${SEGMENT_COUNT} orbital seams remain open`);
    }
    if (!allContOk) failureReasons.push('Continuity below threshold');
    if (!allIntOk) failureReasons.push('Structural integrity / spin-compression incomplete');
    if (!allCoolOk) failureReasons.push('Thermal cooling and vitrification stabilization incomplete');

    const isComplete = failureReasons.length === 0;

    return {
      isComplete,
      timeElapsed: this.timeElapsed,
      meanMaterialInventory: sumInv / SEGMENT_COUNT,
      meanCoverage: sumCov / SEGMENT_COUNT,
      meanContinuity: sumCont / SEGMENT_COUNT,
      meanIntegrity: sumInt / SEGMENT_COUNT,
      meanCooling: sumCool / SEGMENT_COUNT,
      closedSeamsCount,
      totalSeams: SEGMENT_COUNT,
      incompleteArcCount,
      failureReasons,
    };
  }

  public createSnapshot(): EngineSnapshot {
    return cloneSnapshot({
      scenario: this.scenario,
      seed: this.seed,
      timeElapsed: this.timeElapsed,
      feedstockCut: this.feedstockCut,
      planetRotationAngle: this.planetRotationAngle,
      ringRotationAngle: this.ringRotationAngle,
      preparedFeedstock: this.preparedFeedstock,
      queuedMaterial: this.queuedMaterial,
      initialTotalMass: this.initialTotalMass,
      nextPacketId: this.nextPacketId,
      packets: this.packets,
      segments: this.segments,
      campaign: this.campaign,
    });
  }

  public applySnapshot(snap: EngineSnapshot): void {
    const copy = cloneSnapshot(snap);
    this.scenario = copy.scenario;
    this.seed = copy.seed;
    this.timeElapsed = copy.timeElapsed;
    this.feedstockCut = copy.feedstockCut;
    this.planetRotationAngle = copy.planetRotationAngle;
    this.ringRotationAngle = copy.ringRotationAngle;
    this.preparedFeedstock = copy.preparedFeedstock;
    this.queuedMaterial = copy.queuedMaterial;
    this.initialTotalMass = copy.initialTotalMass;
    this.nextPacketId = copy.nextPacketId;
    this.packets = copy.packets;
    this.segments = copy.segments;
    this.campaign = copy.campaign;
  }

  private recordKeyframe(force: boolean): void {
    if (!force && this.keyframes.length >= MAX_KEYFRAMES) return;
    this.keyframes.push(this.createSnapshot());
    this.lastKeyframeTime = this.timeElapsed;
  }

  public getKeyframeCount(): number {
    return this.keyframes.length;
  }

  public getKeyframeSummary(index: number): { timeElapsed: number; closedSeamsCount: number } | null {
    const snap = this.keyframes[index];
    if (!snap) return null;
    const closedSeamsCount = snap.segments.reduce((acc, s) => acc + (s.seamRightClosed ? 1 : 0), 0);
    return { timeElapsed: snap.timeElapsed, closedSeamsCount };
  }

  public restoreKeyframe(index: number): boolean {
    const snap = this.keyframes[index];
    if (!snap) return false;
    this.applySnapshot(snap);
    return true;
  }

  /**
   * Restores or deterministically computes the exact moment right before the final orbital seam welds shut.
   */
  public prepareFinalSeamReplay(): void {
    // Check existing keyframes if we are already in standard mode
    if (this.scenario === 'standard') {
      for (let i = this.keyframes.length - 1; i >= 0; i--) {
        const snap = this.keyframes[i];
        const closed = snap.segments.reduce((acc, s) => acc + (s.seamRightClosed ? 1 : 0), 0);
        if (closed >= 67 && closed <= 70) {
          this.applySnapshot(snap);
          return;
        }
      }
    }

    // Deterministically advance a fresh standard run until 69 of 72 seams are closed
    this.reset('standard', this.seed);
    let safety = 0;
    while (safety < 4000) {
      this.step(0.5);
      const closed = this.segments.reduce((acc, s) => acc + (s.seamRightClosed ? 1 : 0), 0);
      if (closed >= 69) {
        break;
      }
      safety++;
    }
  }
}
