import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { getBikeById, type BikeSpec } from '../data/bikes';
import { getCircuit, type CircuitData, type TrackId, type UpcomingCornerCue, type SurfaceType } from '../engine/track';
import {
  computeBikeVisualRotation,
  createInitialPhysicsState,
  updatePhysics,
  type BikePhysicsState,
  type PhysicsAssists,
  type SectorRecord,
} from '../engine/physics';
import {
  AutoOptimizeGovernor,
  type AutoOptimizeSnapshot,
  type GraphicsFlags,
  type GraphicsSettings,
} from '../engine/AutoOptimize';
import {
  GhostLapRecorder,
  sampleGhostAtTime,
  type GhostRecording,
  type GhostSample,
} from '../engine/ghost';
import { ReplayVideoRecorder } from '../engine/replayRecorder';
import { InputManager, type TouchControlState } from '../engine/input';
import { MotoAudioEngine } from '../engine/audio';
import { createProceduralTextures } from '../scene/textures';
import {
  createBikeRig,
  createGhostBikeRig,
  createRemoteOpponentRig,
  updateBikeRigVisuals,
  type BikeRig,
  type GhostBikeRig,
  type RemoteOpponentRig,
} from '../scene/bikeMesh';
import type { MultiplayerRiderSnapshot } from '../services/multiplayer';
import { createTrackScene, type TrackSceneBundle } from '../scene/trackMesh';
import { createCameraRigState, updateCameraRig, type CameraMode } from '../scene/cameraRig';

export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export interface HudTelemetry {
  speedKmh: number;
  rpm: number;
  redlineRpm: number;
  shiftRpm: number;
  gear: number;
  leanDeg: number;
  maxLeanDeg: number;
  gripUsage: number;
  tireTempC: number;
  rearSlide: number;
  wheelieDeg: number;
  forkCompression: number;
  surface: SurfaceType;
  tcActive: boolean;
  absActive: boolean;
  antiWheelieActive: boolean;
  lap: number;
  lapTimeSec: number;
  totalTimeSec: number;
  penaltySec: number;
  bestLapSec: number | null;
  lastLapSec: number | null;
  currentSectors: SectorRecord;
  bestSectors: SectorRecord;
  upcomingCorner: UpcomingCornerCue | null;
  crashBanner: string | null;
  wrongWay: boolean;
  bikeX: number;
  bikeZ: number;
  bikeYaw: number;
  ghostX: number | null;
  ghostZ: number | null;
  ghostActiveLabel: string | null;
  gamepadConnected: boolean;
  gamepadName: string;
  fps: number;
  activeWidth: number;
  activeHeight: number;
  resolutionScale: number;
  maxSpeedKmh: number;
}

export interface CompletedLapEvent {
  lapNumber: number;
  lapTimeSec: number;
  clean: boolean;
  sectors: SectorRecord;
  maxSpeedKmh: number;
  ghostSamples: GhostSample[] | null;
}

export interface SessionFinishPayload {
  finalTelemetry: HudTelemetry;
  completedLaps: number;
  cleanLaps: number;
  maxSpeedKmh: number;
  bestLapGhostSamples: GhostSample[] | null;
  replayBlob: Blob | null;
}

export interface GameControllerHandle {
  restartSession: () => void;
  resetBike: () => void;
  unlockAudio: () => void;
  getTouchState: () => TouchControlState | null;
  getWebGLRendererString: () => string;
  getCurrentReplayBlob: () => Promise<Blob | null>;
}

interface GameCanvasProps {
  phase: GamePhase;
  bikeId: string;
  trackId: TrackId;
  cameraMode: CameraMode;
  assists: PhysicsAssists;
  graphicsSettings: GraphicsSettings;
  activeGhost: GhostRecording | null;
  ghostEnabled: boolean;
  muted: boolean;
  multiplayerRiders?: MultiplayerRiderSnapshot[];
  multiplayerLocalSessionId?: string | null;
  multiplayerFrozen?: boolean;
  onMultiplayerTelemetry?: (payload: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    leanAngle: number;
    pitch: number;
    speedKmh: number;
    rpm: number;
    wheelieState: number;
    trackProgress: number;
    currentSector: number;
  }) => void;
  onTelemetry: (t: HudTelemetry) => void;
  onGraphicsSnapshot?: (snap: AutoOptimizeSnapshot) => void;
  onLapComplete?: (ev: CompletedLapEvent) => void;
  onSessionFinish: (payload: SessionFinishPayload) => void;
  onToggleCamera: () => void;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onStartFromTitle: () => void;
  controllerRef: React.MutableRefObject<GameControllerHandle | null>;
}

function probeWebGLInfo(): { isSoftwareGl: boolean; rendererString: string } {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return { isSoftwareGl: true, rendererString: 'WebGL Unavailable' };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return {
      isSoftwareGl: /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu),
      rendererString: gpu || 'WebGL Default Renderer',
    };
  } catch {
    return { isSoftwareGl: true, rendererString: 'WebGL Probe Blocked' };
  }
}

function snapshotTelemetry(
  s: BikePhysicsState,
  bike: BikeSpec,
  gamepadConnected: boolean,
  gamepadName: string,
  fps: number,
  activeWidth: number,
  activeHeight: number,
  resolutionScale: number,
  maxSpeedKmh: number,
  ghostPose: GhostSample | null,
  ghostLabel: string | null,
): HudTelemetry {
  return {
    speedKmh: s.speedKmh,
    rpm: s.rpm,
    redlineRpm: bike.redlineRpm,
    shiftRpm: bike.shiftRpm,
    gear: s.gear,
    leanDeg: s.leanDeg,
    maxLeanDeg: bike.maxLeanDeg,
    gripUsage: s.gripUsage,
    tireTempC: s.tireTempC,
    rearSlide: s.rearSlide,
    wheelieDeg: (s.wheelieRad * 180) / Math.PI,
    forkCompression: s.forkCompression,
    surface: s.surface,
    tcActive: s.tcActive,
    absActive: s.absActive,
    antiWheelieActive: s.antiWheelieActive,
    lap: s.lap,
    lapTimeSec: s.lapTimeSec,
    totalTimeSec: s.totalTimeSec,
    penaltySec: s.penaltySec,
    bestLapSec: s.bestLapSec,
    lastLapSec: s.lastLapSec,
    currentSectors: { ...s.currentSectors },
    bestSectors: { ...s.bestSectors },
    upcomingCorner: s.upcomingCorner ? { ...s.upcomingCorner } : null,
    crashBanner: s.crashBanner,
    wrongWay: s.wrongWay,
    bikeX: s.x,
    bikeZ: s.z,
    bikeYaw: s.yaw,
    ghostX: ghostPose ? ghostPose.x : null,
    ghostZ: ghostPose ? ghostPose.z : null,
    ghostActiveLabel: ghostPose ? ghostLabel : null,
    gamepadConnected,
    gamepadName,
    fps,
    activeWidth,
    activeHeight,
    resolutionScale,
    maxSpeedKmh,
  };
}

export function GameCanvas(props: GameCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const { isSoftwareGl, rendererString } = probeWebGLInfo();
    let currentTrackId: TrackId = propsRef.current.trackId;
    let circuit: CircuitData = getCircuit(currentTrackId);
    let currentBike: BikeSpec = getBikeById(propsRef.current.bikeId);
    let currentBikeId = currentBike.id;
    let currentWetMode = propsRef.current.assists.wetMode;

    // 1. Auto-Optimize Graphics Governor
    const governor = new AutoOptimizeGovernor(propsRef.current.graphicsSettings, isSoftwareGl);
    let activeFlags: GraphicsFlags = governor.getFlags();
    const baseDpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);

    // 2. Renderer setup (Three.js PBR + Software-WebGL guard)
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl && activeFlags.antialiasing,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: isSoftwareGl,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = activeFlags.shadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const applyResolutionScale = (flags: GraphicsFlags) => {
      const w = container.clientWidth || window.innerWidth;
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      const aaScaleCap = flags.antialiasing ? 1.0 : 0.92;
      const effectiveDpr = Math.max(0.55, baseDpr * flags.resolutionScale * aaScaleCap);
      renderer.setPixelRatio(effectiveDpr);
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = `${w}px`;
      renderer.domElement.style.height = `${h}px`;
    };

    applyResolutionScale(activeFlags);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);

    // 3. Scene, Environment Reflections, Sky & 3-Point Outdoor Lighting
    const scene = new THREE.Scene();
    const dryFogColor = new THREE.Color(0xcbdcf0);
    const wetFogColor = new THREE.Color(0x5b6776);
    scene.background = dryFogColor.clone();
    scene.fog = new THREE.FogExp2(dryFogColor.getHex(), 0.00145);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    pmremGenerator.dispose();

    const sky = new Sky();
    sky.scale.setScalar(2600);
    const skyUniforms = sky.material.uniforms;
    skyUniforms['turbidity'].value = 4.2;
    skyUniforms['rayleigh'].value = 1.65;
    skyUniforms['mieCoefficient'].value = 0.004;
    skyUniforms['mieDirectionalG'].value = 0.82;
    const sunVec = new THREE.Vector3();
    sunVec.setFromSphericalCoords(1, THREE.MathUtils.degToRad(62), THREE.MathUtils.degToRad(210));
    skyUniforms['sunPosition'].value.copy(sunVec);
    scene.add(sky);

    const sunLight = new THREE.DirectionalLight(0xfff1dc, 2.35);
    sunLight.position.set(-70, 95, -60);
    sunLight.castShadow = activeFlags.shadows;
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 240;
    const shadowRange = 36;
    sunLight.shadow.camera.left = -shadowRange;
    sunLight.shadow.camera.right = shadowRange;
    sunLight.shadow.camera.top = shadowRange;
    sunLight.shadow.camera.bottom = -shadowRange;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);
    scene.add(sunLight.target);

    const hemiLight = new THREE.HemisphereLight(0x9bc4f2, 0x3b4834, 0.92);
    scene.add(hemiLight);

    const rimLight = new THREE.DirectionalLight(0xa5d8ff, 0.55);
    rimLight.position.set(60, 42, 75);
    scene.add(rimLight);

    // 4. Camera
    const camera = new THREE.PerspectiveCamera(
      64,
      (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
      0.08,
      1400,
    );
    const camRigState = createCameraRigState();

    // 5. Procedural Textures, Track, Hero Bike & Translucent Ghost Bike
    const textures = createProceduralTextures(renderer.capabilities.getMaxAnisotropy());
    let trackBundle: TrackSceneBundle = createTrackScene(circuit, textures, activeFlags.shadows);
    scene.add(trackBundle.group);

    let bikeRig: BikeRig = createBikeRig(currentBike, textures, activeFlags.shadows);
    scene.add(bikeRig.root);

    let ghostRig: GhostBikeRig = createGhostBikeRig(currentBike, textures);
    scene.add(ghostRig.root);

    const remoteRigs = new Map<string, { bikeId: string; rig: RemoteOpponentRig }>();

    let physicsState = createInitialPhysicsState(currentBike, circuit);
    let sessionFinishEmitted = false;
    let sessionMaxSpeedKmh = 0;
    let sessionCompletedLaps = 0;
    let sessionCleanLaps = 0;
    let penaltyAtLapStart = 0;
    let lastObservedLap = 1;
    let latestFps = 60;

    // 6. Ghost Recorder (15 Hz) & WebM Video Replay Recorder
    const ghostRecorder = new GhostLapRecorder();
    const replayRecorder = new ReplayVideoRecorder();

    const applyGraphicsAndAtmosphere = (flags: GraphicsFlags, wet: boolean) => {
      activeFlags = flags;
      renderer.shadowMap.enabled = flags.shadows;
      sunLight.castShadow = flags.shadows;
      trackBundle.setGraphicsFlags(flags, wet);
      sky.visible = !wet && flags.skybox;

      const biome = circuit.biome;

      if (wet) {
        const wetTint =
          biome === 'sakura'
            ? 0x676270
            : biome === 'desert'
              ? 0x6f6158
              : biome === 'alpine'
                ? 0x6c7b8c
                : wetFogColor.getHex();
        scene.background = new THREE.Color(wetTint);
        (scene.fog as THREE.FogExp2).color.setHex(wetTint);
        (scene.fog as THREE.FogExp2).density = 0.0034;
        sunLight.intensity = 1.15;
        sunLight.color.setHex(0xcfdbe8);
        hemiLight.color.setHex(0x8899ad);
        hemiLight.groundColor.setHex(0x283038);
        hemiLight.intensity = 1.05;
        rimLight.color.setHex(0x94a3b8);
        rimLight.intensity = 0.4;
      } else if (biome === 'sakura') {
        // Soft Japanese spring afternoon sky with subtle blossom warmth
        const sakuraBg = 0xf2dce6;
        scene.background = new THREE.Color(sakuraBg);
        (scene.fog as THREE.FogExp2).color.setHex(sakuraBg);
        (scene.fog as THREE.FogExp2).density = 0.0012;
        skyUniforms['turbidity'].value = 5.4;
        skyUniforms['rayleigh'].value = 1.25;
        skyUniforms['mieCoefficient'].value = 0.0055;
        skyUniforms['mieDirectionalG'].value = 0.8;
        sunVec.setFromSphericalCoords(1, THREE.MathUtils.degToRad(58), THREE.MathUtils.degToRad(205));
        skyUniforms['sunPosition'].value.copy(sunVec);
        sunLight.intensity = 2.35;
        sunLight.color.setHex(0xfff0ea);
        hemiLight.color.setHex(0xf9d5e8);
        hemiLight.groundColor.setHex(0x4b5c46);
        hemiLight.intensity = 1.04;
        rimLight.color.setHex(0xffcfe3);
        rimLight.intensity = 0.62;
      } else if (biome === 'desert') {
        // Warm golden-hour sunset desert canyon lighting
        const desertBg = 0xe8b582;
        scene.background = new THREE.Color(desertBg);
        (scene.fog as THREE.FogExp2).color.setHex(desertBg);
        (scene.fog as THREE.FogExp2).density = 0.00115;
        skyUniforms['turbidity'].value = 9.2;
        skyUniforms['rayleigh'].value = 2.35;
        skyUniforms['mieCoefficient'].value = 0.007;
        skyUniforms['mieDirectionalG'].value = 0.86;
        sunVec.setFromSphericalCoords(1, THREE.MathUtils.degToRad(74), THREE.MathUtils.degToRad(235));
        skyUniforms['sunPosition'].value.copy(sunVec);
        sunLight.intensity = 2.55;
        sunLight.color.setHex(0xffcc88);
        hemiLight.color.setHex(0xf6be84);
        hemiLight.groundColor.setHex(0x7c4a2a);
        hemiLight.intensity = 0.96;
        rimLight.color.setHex(0xffb86c);
        rimLight.intensity = 0.65;
      } else if (biome === 'alpine') {
        // Crisp high-altitude arctic sunlight & bright glacial snow bounce
        const alpineBg = 0xcfe4fa;
        scene.background = new THREE.Color(alpineBg);
        (scene.fog as THREE.FogExp2).color.setHex(alpineBg);
        (scene.fog as THREE.FogExp2).density = 0.00105;
        skyUniforms['turbidity'].value = 2.2;
        skyUniforms['rayleigh'].value = 1.85;
        skyUniforms['mieCoefficient'].value = 0.003;
        skyUniforms['mieDirectionalG'].value = 0.78;
        sunVec.setFromSphericalCoords(1, THREE.MathUtils.degToRad(50), THREE.MathUtils.degToRad(195));
        skyUniforms['sunPosition'].value.copy(sunVec);
        sunLight.intensity = 2.5;
        sunLight.color.setHex(0xffffff);
        hemiLight.color.setHex(0xbbe0ff);
        hemiLight.groundColor.setHex(0x9ab0c4);
        hemiLight.intensity = 1.1;
        rimLight.color.setHex(0xd4edff);
        rimLight.intensity = 0.65;
      } else {
        scene.background = dryFogColor.clone();
        (scene.fog as THREE.FogExp2).color.copy(dryFogColor);
        (scene.fog as THREE.FogExp2).density = 0.00145;
        skyUniforms['turbidity'].value = 4.2;
        skyUniforms['rayleigh'].value = 1.65;
        skyUniforms['mieCoefficient'].value = 0.004;
        skyUniforms['mieDirectionalG'].value = 0.82;
        sunVec.setFromSphericalCoords(1, THREE.MathUtils.degToRad(62), THREE.MathUtils.degToRad(210));
        skyUniforms['sunPosition'].value.copy(sunVec);
        sunLight.intensity = biome === 'valley' ? 2.42 : 2.35;
        sunLight.color.setHex(biome === 'valley' ? 0xfff4dd : 0xfff1dc);
        hemiLight.color.setHex(0x9bc4f2);
        hemiLight.groundColor.setHex(0x3b4834);
        hemiLight.intensity = 0.92;
        rimLight.color.setHex(0xa5d8ff);
        rimLight.intensity = 0.55;
      }

      applyResolutionScale(flags);
    };
    applyGraphicsAndAtmosphere(activeFlags, currentWetMode);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // 7. Audio & Input Managers
    const audio = new MotoAudioEngine();
    const inputManager = new InputManager(
      {
        onToggleCamera: () => propsRef.current.onToggleCamera(),
        onTogglePause: () => propsRef.current.onTogglePause(),
        onToggleMute: () => propsRef.current.onToggleMute(),
        onStartFromTitle: () => propsRef.current.onStartFromTitle(),
      },
      () => propsRef.current.phase === 'title',
      () => propsRef.current.phase === 'playing',
    );

    const resetSessionRuntime = (startRecording: boolean) => {
      inputManager.clearHeldInputs();
      physicsState = createInitialPhysicsState(currentBike, circuit);
      sessionFinishEmitted = false;
      sessionMaxSpeedKmh = 0;
      sessionCompletedLaps = 0;
      sessionCleanLaps = 0;
      penaltyAtLapStart = 0;
      lastObservedLap = 1;
      camRigState.initialized = false;
      ghostRecorder.resetSession();
      ghostRig.setVisible(false);

      if (startRecording && !isSoftwareGl) {
        replayRecorder.start(renderer.domElement, 30);
      } else if (!startRecording) {
        replayRecorder.dispose();
      }
    };

    const swapBikeIfNeeded = (targetBikeId: string, resetState: boolean) => {
      if (targetBikeId === currentBikeId && !resetState) return;
      currentBike = getBikeById(targetBikeId);
      currentBikeId = currentBike.id;

      scene.remove(bikeRig.root);
      bikeRig.dispose();
      bikeRig = createBikeRig(currentBike, textures, activeFlags.shadows);
      scene.add(bikeRig.root);

      scene.remove(ghostRig.root);
      ghostRig.dispose();
      ghostRig = createGhostBikeRig(currentBike, textures);
      scene.add(ghostRig.root);

      audio.setBikeConfig(currentBike);

      if (resetState) {
        resetSessionRuntime(false);
      }
    };

    const swapTrackIfNeeded = (targetTrackId: TrackId) => {
      if (targetTrackId === currentTrackId) return;
      currentTrackId = targetTrackId;
      circuit = getCircuit(currentTrackId);

      scene.remove(trackBundle.group);
      trackBundle.dispose();
      trackBundle = createTrackScene(circuit, textures, activeFlags.shadows);
      scene.add(trackBundle.group);
      applyGraphicsAndAtmosphere(activeFlags, currentWetMode);
      resetSessionRuntime(false);
    };

    const getActiveBufferDims = () => ({
      w: renderer.domElement.width || Math.round((container.clientWidth || window.innerWidth) * baseDpr),
      h: renderer.domElement.height || Math.round((container.clientHeight || window.innerHeight) * baseDpr),
    });

    propsRef.current.controllerRef.current = {
      restartSession: () => {
        resetSessionRuntime(true);
        const dims = getActiveBufferDims();
        propsRef.current.onTelemetry(
          snapshotTelemetry(
            physicsState,
            currentBike,
            inputManager.gamepadConnected,
            inputManager.gamepadName,
            latestFps,
            dims.w,
            dims.h,
            activeFlags.resolutionScale,
            sessionMaxSpeedKmh,
            null,
            null,
          ),
        );
      },
      resetBike: () => {
        inputManager.triggerReset();
      },
      unlockAudio: () => {
        audio.unlockAndStart(currentBike);
        audio.setMuted(propsRef.current.muted);
      },
      getTouchState: () => inputManager.touch,
      getWebGLRendererString: () => rendererString,
      getCurrentReplayBlob: () => replayRecorder.stop(),
    };

    // 8. Responsive ResizeObserver
    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      applyResolutionScale(activeFlags);
      renderer.render(scene, camera);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    // 9. Software-WebGL afterDraw pacing helper
    let disposed = false;
    let frameId = 0;
    let lastPerf = performance.now();
    let elapsedSec = 0;
    let lastHudPushSec = 0;
    let lastGovPushSec = -1;
    let prevPhase: GamePhase = propsRef.current.phase;
    let lastSettingsJson = JSON.stringify(propsRef.current.graphicsSettings);

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const st = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(() => {
            if (!disposed) frameId = requestAnimationFrame(cb);
          }, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const realFrameDeltaMs = Math.max(1, now - lastPerf);
      const rawDt = Math.min(realFrameDeltaMs / 1000, 0.05);
      lastPerf = now;
      elapsedSec += rawDt;

      const {
        phase,
        bikeId,
        trackId,
        cameraMode,
        assists,
        graphicsSettings,
        activeGhost,
        ghostEnabled,
        muted,
        onTelemetry,
        onGraphicsSnapshot,
        onLapComplete,
        onSessionFinish,
      } = propsRef.current;

      // Sync Graphics Settings into Auto-Optimize Governor
      const settingsJson = JSON.stringify(graphicsSettings);
      if (settingsJson !== lastSettingsJson) {
        lastSettingsJson = settingsJson;
        if (governor.updateSettings(graphicsSettings)) {
          applyGraphicsAndAtmosphere(governor.getFlags(), currentWetMode);
        }
      }

      // Record frame in Auto-Optimize Governor (skip software WebGL artificial 80ms pacing from false degradation)
      const measuredMs = isSoftwareGl ? Math.min(realFrameDeltaMs, 22) : realFrameDeltaMs;
      const govResult = governor.recordFrame(measuredMs, now);
      latestFps = govResult.snapshot.fps;
      if (govResult.changed) {
        applyGraphicsAndAtmosphere(govResult.snapshot.flags, currentWetMode);
      }
      if (onGraphicsSnapshot && elapsedSec - lastGovPushSec >= 0.45) {
        lastGovPushSec = elapsedSec;
        onGraphicsSnapshot(govResult.snapshot);
      }

      // Live Track swap
      if (trackId !== currentTrackId) {
        swapTrackIfNeeded(trackId);
      }

      // Live Bike mesh swap
      if (bikeId !== currentBikeId) {
        swapBikeIfNeeded(bikeId, phase === 'title');
      }

      // Sync phase transitions
      if (phase !== prevPhase) {
        if (phase === 'playing' && prevPhase === 'title') {
          resetSessionRuntime(true);
          audio.unlockAndStart(currentBike);
        } else if (phase === 'title') {
          replayRecorder.dispose();
          ghostRig.setVisible(false);
        }
        audio.setPaused(phase !== 'playing');
        prevPhase = phase;
      }

      audio.setMuted(muted);

      // Live Wet/Dry weather transition
      if (assists.wetMode !== currentWetMode) {
        currentWetMode = assists.wetMode;
        applyGraphicsAndAtmosphere(activeFlags, currentWetMode);
      }

      const inputSnap = inputManager.poll();
      let ghostPose: GhostSample | null = null;
      let ghostLabel: string | null = null;

      if (phase === 'playing') {
        const preLapTime = physicsState.lapTimeSec;
        const preSectors = { ...physicsState.currentSectors };
        const preFinished = physicsState.sessionFinished;

        if (!propsRef.current.multiplayerFrozen) {
          updatePhysics(physicsState, currentBike, circuit, inputSnap, assists, rawDt);
        } else {
          // Hold rider on the starting grid while allowing revving during 3-2-1 countdown
          physicsState.rpm =
            currentBike.idleRpm + inputSnap.throttle * (currentBike.redlineRpm * 0.65 - currentBike.idleRpm);
        }
        audio.update(physicsState, currentBike, assists.wetMode);

        sessionMaxSpeedKmh = Math.max(sessionMaxSpeedKmh, physicsState.speedKmh);

        // 15 Hz Ghost Telemetry Sampling
        const visualRot = computeBikeVisualRotation(physicsState, elapsedSec);
        ghostRecorder.maybeRecord({
          t: physicsState.lapTimeSec,
          x: physicsState.x,
          y: physicsState.y,
          z: physicsState.z,
          yaw: visualRot.yawY,
          lean: visualRot.bankRollZ + visualRot.leanRollZ,
          pitch: visualRot.pitchX,
        });

        // Push 20 Hz telemetry when in a Colyseus multiplayer race
        if (propsRef.current.onMultiplayerTelemetry) {
          const wheelieState =
            physicsState.wheelieRad > 0.06
              ? 1
              : physicsState.forkCompression > 0.88
                ? 2
                : 0;
          propsRef.current.onMultiplayerTelemetry({
            x: physicsState.x,
            y: physicsState.y,
            z: physicsState.z,
            yaw: visualRot.yawY,
            leanAngle: physicsState.leanDeg,
            pitch: (visualRot.pitchX * 180) / Math.PI,
            speedKmh: physicsState.speedKmh,
            rpm: Math.round(physicsState.rpm),
            wheelieState,
            trackProgress:
              circuit.totalLength > 0
                ? Math.min(1, Math.max(0, physicsState.trackS / circuit.totalLength))
                : 0,
            currentSector: Math.max(0, physicsState.sector - 1),
          });
        }

        // Detect completed lap (lap counter incremented or session just crossed finish)
        const crossedLap =
          physicsState.lap > lastObservedLap || (physicsState.sessionFinished && !preFinished);
        if (crossedLap) {
          const completedLapNum = lastObservedLap;
          lastObservedLap = physicsState.lap;
          const lapTime = physicsState.lastLapSec ?? preLapTime;
          const lapClean = physicsState.penaltySec <= penaltyAtLapStart + 0.01;
          penaltyAtLapStart = physicsState.penaltySec;

          sessionCompletedLaps += 1;
          if (lapClean) sessionCleanLaps += 1;

          const bestLapSamples = ghostRecorder.commitCompletedLap(lapTime);
          onLapComplete?.({
            lapNumber: completedLapNum,
            lapTimeSec: lapTime,
            clean: lapClean,
            sectors: preSectors,
            maxSpeedKmh: sessionMaxSpeedKmh,
            ghostSamples: bestLapSamples,
          });
        }

        // Update Translucent Ghost Bike Pose (race session best ghost, saved personal best, or Leaderboard #1!)
        const sessionGhost = ghostRecorder.getBestLapGhost();
        let replaySamples: GhostSample[] | null = null;
        if (ghostEnabled) {
          if (activeGhost && activeGhost.trackId === currentTrackId && activeGhost.samples.length > 2) {
            replaySamples = activeGhost.samples;
            ghostLabel = activeGhost.label;
          } else if (sessionGhost && sessionGhost.samples.length > 2) {
            replaySamples = sessionGhost.samples;
            ghostLabel = 'Session Best';
          }
        }

        if (replaySamples) {
          ghostPose = sampleGhostAtTime(replaySamples, physicsState.lapTimeSec);
          if (ghostPose) {
            ghostRig.setVisible(true);
            ghostRig.updatePose(ghostPose, elapsedSec);
          } else {
            ghostRig.setVisible(false);
          }
        } else {
          ghostRig.setVisible(false);
        }

        // Checkered Flag Session Finish
        if (physicsState.sessionFinished && !sessionFinishEmitted) {
          sessionFinishEmitted = true;
          const dims = getActiveBufferDims();
          const finalTel = snapshotTelemetry(
            physicsState,
            currentBike,
            inputSnap.gamepadConnected,
            inputSnap.gamepadName,
            latestFps,
            dims.w,
            dims.h,
            activeFlags.resolutionScale,
            sessionMaxSpeedKmh,
            null,
            null,
          );
          const bestGhost = ghostRecorder.getBestLapGhost();
          const finalLaps = sessionCompletedLaps;
          const finalClean = sessionCleanLaps;
          const finalMaxSpd = sessionMaxSpeedKmh;

          void replayRecorder.stop().then((replayBlob) => {
            onSessionFinish({
              finalTelemetry: finalTel,
              completedLaps: finalLaps,
              cleanLaps: finalClean,
              maxSpeedKmh: finalMaxSpd,
              bestLapGhostSamples: bestGhost?.samples ?? null,
              replayBlob,
            });
          });
        }
      } else if (phase === 'title') {
        physicsState.rpm = currentBike.idleRpm + Math.sin(elapsedSec * 4.5) * 45;
        ghostRig.setVisible(false);
      }

      // Update 3D bike rig + articulated MotoGP rider meshes
      const showFullRider = phase === 'title' || cameraMode === 'chase';
      updateBikeRigVisuals(
        bikeRig,
        physicsState,
        currentBike,
        inputSnap,
        currentWetMode,
        elapsedSec,
        showFullRider,
      );

      // Sync remote Colyseus multiplayer opponent bikes in 3D scene
      const mpRiders = propsRef.current.multiplayerRiders;
      const localSid = propsRef.current.multiplayerLocalSessionId;
      const activeRemoteIds = new Set<string>();
      if (phase === 'playing' && Array.isArray(mpRiders)) {
        for (const r of mpRiders) {
          if (!r.connected || r.sessionId === localSid) continue;
          activeRemoteIds.add(r.sessionId);
          let entry = remoteRigs.get(r.sessionId);
          if (!entry || entry.bikeId !== r.bikeId) {
            if (entry) {
              scene.remove(entry.rig.root);
              entry.rig.dispose();
            }
            const oppBike = getBikeById(r.bikeId);
            const rig = createRemoteOpponentRig(oppBike, textures, activeFlags.shadows);
            scene.add(rig.root);
            entry = { bikeId: r.bikeId, rig };
            remoteRigs.set(r.sessionId, entry);
          }
          entry.rig.updatePose(
            {
              x: r.x,
              y: r.y,
              z: r.z,
              yaw: r.yaw,
              leanAngle: r.leanAngle,
              pitch: r.pitch,
              speedKmh: r.speedKmh,
              wheelieState: r.wheelieState,
            },
            rawDt,
            elapsedSec,
          );
        }
      }
      for (const [sid, entry] of remoteRigs.entries()) {
        if (!activeRemoteIds.has(sid)) {
          scene.remove(entry.rig.root);
          entry.rig.dispose();
          remoteRigs.delete(sid);
        }
      }

      // Keep sun shadow frustum centered on bike
      sunLight.position.set(physicsState.x - 58, physicsState.y + 82, physicsState.z - 52);
      sunLight.target.position.set(physicsState.x, physicsState.y, physicsState.z);
      sunLight.target.updateMatrixWorld();

      // Update Helmet Cam / Chase Cam / Title Turntable Orbit
      updateCameraRig(
        camera,
        camRigState,
        bikeRig,
        physicsState,
        cameraMode,
        phase === 'title',
        rawDt,
        elapsedSec,
      );

      // Update Rain & Rear-Tire Spray particles
      trackBundle.updateWeatherVisuals(currentWetMode, camera.position, physicsState, rawDt);

      // Render frame
      renderer.render(scene, camera);

      // Push throttled telemetry (~12 Hz) to React HUD
      if (phase === 'playing' && elapsedSec - lastHudPushSec >= 0.08) {
        lastHudPushSec = elapsedSec;
        const dims = getActiveBufferDims();
        onTelemetry(
          snapshotTelemetry(
            physicsState,
            currentBike,
            inputSnap.gamepadConnected,
            inputSnap.gamepadName,
            latestFps,
            dims.w,
            dims.h,
            activeFlags.resolutionScale,
            sessionMaxSpeedKmh,
            ghostPose,
            ghostLabel,
          ),
        );
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    const dims = getActiveBufferDims();
    propsRef.current.onTelemetry(
      snapshotTelemetry(
        physicsState,
        currentBike,
        inputManager.gamepadConnected,
        inputManager.gamepadName,
        latestFps,
        dims.w,
        dims.h,
        activeFlags.resolutionScale,
        0,
        null,
        null,
      ),
    );
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      replayRecorder.dispose();
      inputManager.dispose();
      audio.dispose();
      bikeRig.dispose();
      ghostRig.dispose();
      for (const entry of remoteRigs.values()) {
        scene.remove(entry.rig.root);
        entry.rig.dispose();
      }
      remoteRigs.clear();
      trackBundle.dispose();
      textures.dispose();
      envRT.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div
      ref={mountRef}
      className="fixed inset-0 w-screen h-screen overflow-hidden select-none bg-[#0a0c10]"
      aria-label="3D MotoGP Racing Viewport"
    />
  );
}
