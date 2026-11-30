import type { RiderInput } from './physics';

export type TouchSteerMode = 'slide' | 'buttons' | 'tilt';

export interface TiltSteerParams {
  beta: number | null;
  gamma: number | null;
  screenAngle: number;
  baselineDeg?: number | null;
  deadzoneDeg?: number;
  maxTiltDeg?: number;
  invert?: boolean;
}

export function normalizeScreenAngle(angle: number): 0 | 90 | 180 | 270 {
  const mod = ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
  if (mod === 90 || mod === 180 || mod === 270) return mod;
  return 0;
}

export function getScreenOrientationAngle(): 0 | 90 | 180 | 270 {
  if (typeof window === 'undefined') return 0;
  const screenAngle = window.screen?.orientation?.angle;
  if (typeof screenAngle === 'number' && Number.isFinite(screenAngle)) {
    return normalizeScreenAngle(screenAngle);
  }
  const legacyAngle = (window as unknown as { orientation?: number }).orientation;
  if (typeof legacyAngle === 'number' && Number.isFinite(legacyAngle)) {
    return normalizeScreenAngle(legacyAngle);
  }
  return window.innerWidth > window.innerHeight ? 90 : 0;
}

export function wrapAngleDeg(deg: number): number {
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

/**
 * Converts DeviceOrientationEvent (beta/gamma) into normalized steering [-1..1]
 * across portrait and landscape screen orientations with deadzone and calibration baseline.
 */
export function computeTiltSteerValue({
  beta,
  gamma,
  screenAngle,
  baselineDeg = 0,
  deadzoneDeg = 2.5,
  maxTiltDeg = 32,
  invert = false,
}: TiltSteerParams): { rawDeg: number; deltaDeg: number; steer: number } | null {
  const b = typeof beta === 'number' && Number.isFinite(beta) ? beta : null;
  const g = typeof gamma === 'number' && Number.isFinite(gamma) ? gamma : null;
  const normAngle = normalizeScreenAngle(screenAngle);

  let rawDeg: number | null = null;
  if (normAngle === 0) rawDeg = g;
  else if (normAngle === 180) rawDeg = g !== null ? -g : null;
  else if (normAngle === 90) rawDeg = b;
  else rawDeg = b !== null ? -b : null;

  if (rawDeg === null) return null;

  const base = typeof baselineDeg === 'number' && Number.isFinite(baselineDeg) ? baselineDeg : rawDeg;
  const deltaDeg = wrapAngleDeg(rawDeg - base);
  const absDelta = Math.abs(deltaDeg);

  if (absDelta <= deadzoneDeg) {
    return { rawDeg, deltaDeg, steer: 0 };
  }

  const effectiveSpan = Math.max(5, maxTiltDeg - deadzoneDeg);
  const magnitude = Math.min(1, (absDelta - deadzoneDeg) / effectiveSpan);
  // Subtle non-linear curve gives precision near center while preserving full lock
  const curved = Math.pow(magnitude, 1.15);
  const signed = Math.sign(deltaDeg) * curved * (invert ? -1 : 1);
  return {
    rawDeg,
    deltaDeg,
    steer: Math.max(-1, Math.min(1, signed)),
  };
}

export interface TouchControlState {
  steer: number;      // -1..1
  throttle: number;   // 0..1
  frontBrake: number; // 0..1
  rearBrake: number;  // 0..1
  shiftUpPending: boolean;
  shiftDownPending: boolean;
}

export interface InputSnapshot extends RiderInput {
  gamepadConnected: boolean;
  gamepadName: string;
}

export interface InputActionCallbacks {
  onToggleCamera?: () => void;
  onTogglePause?: () => void;
  onToggleMute?: () => void;
  onStartFromTitle?: () => void;
}

export class InputManager {
  private keys = new Set<string>();
  private shiftUpEdge = false;
  private shiftDownEdge = false;
  private resetEdge = false;

  private prevGpButtons: boolean[] = [];
  public gamepadConnected = false;
  public gamepadName = '';

  public touch: TouchControlState = {
    steer: 0,
    throttle: 0,
    frontBrake: 0,
    rearBrake: 0,
    shiftUpPending: false,
    shiftDownPending: false,
  };

  private callbacks: InputActionCallbacks;
  private isTitleScreen: () => boolean;
  private isPlaying: () => boolean;

  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;
  private boundBlur: () => void;
  private boundVisibility: () => void;
  private boundGpConnected: (e: GamepadEvent) => void;
  private boundGpDisconnected: () => void;

  constructor(
    callbacks: InputActionCallbacks,
    isTitleScreen: () => boolean,
    isPlaying: () => boolean,
  ) {
    this.callbacks = callbacks;
    this.isTitleScreen = isTitleScreen;
    this.isPlaying = isPlaying;

    this.boundKeyDown = this.handleKeyDown.bind(this);
    this.boundKeyUp = this.handleKeyUp.bind(this);
    this.boundBlur = this.clearHeldInputs.bind(this);
    this.boundVisibility = () => {
      if (document.hidden) this.clearHeldInputs();
    };
    this.boundGpConnected = (e: GamepadEvent) => {
      this.gamepadConnected = true;
      this.gamepadName = e.gamepad.id.slice(0, 32);
    };
    this.boundGpDisconnected = () => {
      this.refreshGamepadConnection();
    };

    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('blur', this.boundBlur);
    document.addEventListener('visibilitychange', this.boundVisibility);
    window.addEventListener('gamepadconnected', this.boundGpConnected);
    window.addEventListener('gamepaddisconnected', this.boundGpDisconnected);
    this.refreshGamepadConnection();
  }

  public clearHeldInputs(): void {
    this.keys.clear();
    this.touch.steer = 0;
    this.touch.throttle = 0;
    this.touch.frontBrake = 0;
    this.touch.rearBrake = 0;
    this.shiftUpEdge = false;
    this.shiftDownEdge = false;
    this.resetEdge = false;
  }

  public triggerReset(): void {
    this.resetEdge = true;
  }

  private refreshGamepadConnection(): void {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const active = Array.from(pads).find((p) => p && p.connected);
    this.gamepadConnected = Boolean(active);
    this.gamepadName = active ? active.id.slice(0, 32) : '';
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const code = e.code;
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName;
    const isFormField =
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      Boolean(target?.isContentEditable);

    // Never hijack typing or form controls inside modals/inputs
    if (isFormField) {
      return;
    }

    const hasOpenDialog =
      typeof document !== 'undefined' && Boolean(document.querySelector('[role="dialog"]'));

    // Prevent scrolling on arrows / space during gameplay or bare title screen
    if (
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code) &&
      (this.isPlaying() || (this.isTitleScreen() && !hasOpenDialog && tag !== 'BUTTON'))
    ) {
      e.preventDefault();
    }

    // Enter / Space starts from Title screen (Title-to-Start handshake) only when no dialog/button is focused
    if (
      this.isTitleScreen() &&
      !hasOpenDialog &&
      tag !== 'BUTTON' &&
      tag !== 'A' &&
      (code === 'Enter' || code === 'Space') &&
      !e.repeat
    ) {
      this.callbacks.onStartFromTitle?.();
      return;
    }

    if (!e.repeat) {
      if (code === 'KeyP' || code === 'Escape') {
        if (this.isPlaying() || !this.isTitleScreen()) {
          this.callbacks.onTogglePause?.();
        }
        return;
      }
      if (hasOpenDialog) {
        return;
      }
      if (code === 'KeyC' && this.isPlaying()) {
        this.callbacks.onToggleCamera?.();
      }
      if (code === 'KeyM') {
        this.callbacks.onToggleMute?.();
      }
      if (this.isPlaying()) {
        if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyE') {
          this.shiftUpEdge = true;
        }
        if (code === 'ControlLeft' || code === 'ControlRight' || code === 'KeyQ') {
          this.shiftDownEdge = true;
        }
        if (code === 'KeyR') {
          this.resetEdge = true;
        }
      }
    }

    if (this.isPlaying()) {
      this.keys.add(code);
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  public poll(): InputSnapshot {
    // 1. Keyboard inputs
    let throttle = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    let frontBrake = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
    let rearBrake = this.keys.has('Space') ? 1 : 0;

    let kbSteer = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) kbSteer -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) kbSteer += 1;

    let steer = kbSteer;
    let isAnalogSteer = false;

    let shiftUp = this.shiftUpEdge || this.touch.shiftUpPending;
    let shiftDown = this.shiftDownEdge || this.touch.shiftDownPending;
    let reset = this.resetEdge;

    this.shiftUpEdge = false;
    this.shiftDownEdge = false;
    this.resetEdge = false;
    this.touch.shiftUpPending = false;
    this.touch.shiftDownPending = false;

    // 2. Touch overlay inputs (overrides if active)
    if (Math.abs(this.touch.steer) > 0.01) {
      steer = this.touch.steer;
      isAnalogSteer = true;
    }
    if (this.touch.throttle > throttle) throttle = this.touch.throttle;
    if (this.touch.frontBrake > frontBrake) frontBrake = this.touch.frontBrake;
    if (this.touch.rearBrake > rearBrake) rearBrake = this.touch.rearBrake;

    // 3. Gamepad API polling (auto-detected)
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = Array.from(pads).find((p) => p && p.connected);
    if (gp) {
      this.gamepadConnected = true;
      this.gamepadName = gp.id.slice(0, 32);

      // Left stick X (axis 0) with 0.08 deadzone
      const rawAxis = gp.axes[0] ?? 0;
      if (Math.abs(rawAxis) > 0.08) {
        const shaped = Math.sign(rawAxis) * ((Math.abs(rawAxis) - 0.08) / 0.92);
        steer = Math.max(-1, Math.min(1, shaped));
        isAnalogSteer = true;
      }

      // Standard gamepad mapping: RT = button 7, LT = button 6, A = 0, B = 1, X = 2, Y = 3, LB = 4, RB = 5
      const rt = gp.buttons[7]?.value ?? 0;
      const lt = gp.buttons[6]?.value ?? 0;
      const aBtn = gp.buttons[0]?.pressed ? 1 : 0;
      const xBtn = gp.buttons[2]?.pressed ? 1 : 0;

      throttle = Math.max(throttle, rt > 0.04 ? rt : 0);
      frontBrake = Math.max(frontBrake, lt > 0.04 ? lt : 0);
      rearBrake = Math.max(rearBrake, xBtn);

      const pressed = gp.buttons.map((b) => Boolean(b?.pressed));
      const justPressed = (idx: number) => Boolean(pressed[idx] && !this.prevGpButtons[idx]);

      if (justPressed(5) || (justPressed(0) && !this.isTitleScreen())) shiftUp = true; // RB or A
      if (justPressed(4) || justPressed(1)) shiftDown = true; // LB or B
      if (justPressed(3)) this.callbacks.onToggleCamera?.(); // Y
      if (justPressed(8)) reset = true; // Back / View
      if (justPressed(9)) {
        if (this.isTitleScreen()) this.callbacks.onStartFromTitle?.();
        else this.callbacks.onTogglePause?.();
      }
      if (this.isTitleScreen() && aBtn && justPressed(0)) {
        this.callbacks.onStartFromTitle?.();
      }

      this.prevGpButtons = pressed;
    } else if (this.gamepadConnected) {
      this.gamepadConnected = false;
      this.gamepadName = '';
      this.prevGpButtons = [];
    }

    return {
      throttle,
      frontBrake,
      rearBrake,
      steer,
      shiftUp,
      shiftDown,
      reset,
      isAnalogSteer,
      gamepadConnected: this.gamepadConnected,
      gamepadName: this.gamepadName,
    };
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('blur', this.boundBlur);
    document.removeEventListener('visibilitychange', this.boundVisibility);
    window.removeEventListener('gamepadconnected', this.boundGpConnected);
    window.removeEventListener('gamepaddisconnected', this.boundGpDisconnected);
  }
}
