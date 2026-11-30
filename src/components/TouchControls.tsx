import { useEffect, useRef, useState } from 'react';
import {
  computeTiltSteerValue,
  getScreenOrientationAngle,
  type TouchControlState,
  type TouchSteerMode,
} from '../engine/input';

interface TouchControlsProps {
  visible: boolean;
  steerMode: TouchSteerMode;
  onChangeSteerMode: (mode: TouchSteerMode) => void;
  getTouchState: () => TouchControlState | null;
  autoShift: boolean;
}

type GyroStatus = 'waiting' | 'active' | 'needs_permission' | 'denied' | 'unavailable';

interface DeviceOrientationWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export function TouchControls({
  visible,
  steerMode,
  onChangeSteerMode,
  getTouchState,
  autoShift,
}: TouchControlsProps) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const knobRef = useRef<HTMLDivElement | null>(null);
  const activePointerId = useRef<number | null>(null);

  const tiltKnobRef = useRef<HTMLDivElement | null>(null);
  const tiltDegRef = useRef<HTMLSpanElement | null>(null);
  const baselineRef = useRef<number | null>(null);
  const lastOrientationAngleRef = useRef<number>(getScreenOrientationAngle());
  const smoothedSteerRef = useRef<number>(0);

  const [invertTilt, setInvertTilt] = useState(false);
  const [gyroStatus, setGyroStatus] = useState<GyroStatus>('waiting');
  const [permissionTick, setPermissionTick] = useState(0);

  const requestMotionPermissionIfNeeded = async (): Promise<'granted' | 'denied'> => {
    const DOE =
      typeof DeviceOrientationEvent !== 'undefined'
        ? (DeviceOrientationEvent as unknown as DeviceOrientationWithPermission)
        : undefined;
    if (DOE && typeof DOE.requestPermission === 'function') {
      try {
        const result = await DOE.requestPermission();
        if (result === 'granted') {
          setGyroStatus('waiting');
          setPermissionTick((n) => n + 1);
          return 'granted';
        }
        setGyroStatus('denied');
        return 'denied';
      } catch {
        setGyroStatus('denied');
        return 'denied';
      }
    }
    return 'granted';
  };

  const handleSelectTilt = async () => {
    baselineRef.current = null;
    smoothedSteerRef.current = 0;
    setGyroStatus('waiting');
    onChangeSteerMode('tilt');
    await requestMotionPermissionIfNeeded();
  };

  const handleRecenterTilt = () => {
    baselineRef.current = null;
    smoothedSteerRef.current = 0;
    const state = getTouchState();
    if (state) state.steer = 0;
    if (tiltKnobRef.current) tiltKnobRef.current.style.transform = 'translateX(0px)';
    if (tiltDegRef.current) tiltDegRef.current.textContent = '0°';
  };

  useEffect(() => {
    if (!visible || steerMode !== 'tilt') {
      return;
    }

    if (typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') {
      setGyroStatus('unavailable');
      return;
    }

    let receivedSample = false;
    const DOE = DeviceOrientationEvent as unknown as DeviceOrientationWithPermission;
    const hasIosPermissionApi = typeof DOE.requestPermission === 'function';

    const fallbackTimer = window.setTimeout(() => {
      if (!receivedSample) {
        setGyroStatus((prev) =>
          prev === 'denied' ? 'denied' : hasIosPermissionApi ? 'needs_permission' : 'unavailable',
        );
      }
    }, 1100);

    const onOrientationChange = () => {
      baselineRef.current = null;
      lastOrientationAngleRef.current = getScreenOrientationAngle();
    };

    const onDeviceOrientation = (ev: DeviceOrientationEvent) => {
      const screenAngle = getScreenOrientationAngle();
      if (screenAngle !== lastOrientationAngleRef.current) {
        lastOrientationAngleRef.current = screenAngle;
        baselineRef.current = null;
      }

      const result = computeTiltSteerValue({
        beta: ev.beta,
        gamma: ev.gamma,
        screenAngle,
        baselineDeg: baselineRef.current,
        invert: invertTilt,
      });

      if (!result) return;

      if (!receivedSample) {
        receivedSample = true;
        window.clearTimeout(fallbackTimer);
        setGyroStatus('active');
      }

      if (baselineRef.current === null) {
        baselineRef.current = result.rawDeg;
        return;
      }

      smoothedSteerRef.current += (result.steer - smoothedSteerRef.current) * 0.45;
      const steer = Math.abs(smoothedSteerRef.current) < 0.005 ? 0 : smoothedSteerRef.current;

      const state = getTouchState();
      if (state) state.steer = steer;

      if (tiltKnobRef.current) {
        tiltKnobRef.current.style.transform = `translateX(${(steer * 56).toFixed(1)}px)`;
      }
      if (tiltDegRef.current) {
        tiltDegRef.current.textContent = `${Math.round(result.deltaDeg)}°`;
      }
    };

    window.addEventListener('deviceorientation', onDeviceOrientation);
    window.addEventListener('orientationchange', onOrientationChange);

    return () => {
      window.clearTimeout(fallbackTimer);
      window.removeEventListener('deviceorientation', onDeviceOrientation);
      window.removeEventListener('orientationchange', onOrientationChange);
      smoothedSteerRef.current = 0;
      const state = getTouchState();
      if (state) state.steer = 0;
    };
  }, [visible, steerMode, invertTilt, permissionTick, getTouchState]);

  if (!visible) return null;

  const updateSlideSteer = (clientX: number) => {
    const pad = padRef.current;
    const state = getTouchState();
    if (!pad || !state) return;
    const rect = pad.getBoundingClientRect();
    const norm = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const clamped = Math.max(-1, Math.min(1, norm));
    state.steer = clamped;
    if (knobRef.current) {
      knobRef.current.style.transform = `translateX(${clamped * 54}px)`;
    }
  };

  const resetSlideSteer = () => {
    activePointerId.current = null;
    const state = getTouchState();
    if (state) state.steer = 0;
    if (knobRef.current) {
      knobRef.current.style.transform = 'translateX(0px)';
    }
  };

  const setSteerButton = (val: number) => {
    const state = getTouchState();
    if (state) state.steer = val;
  };

  const setPedal = (key: 'throttle' | 'frontBrake' | 'rearBrake', val: number) => {
    const state = getTouchState();
    if (state) state[key] = val;
  };

  const triggerShift = (dir: 'up' | 'down') => {
    const state = getTouchState();
    if (!state) return;
    if (dir === 'up') state.shiftUpPending = true;
    else state.shiftDownPending = true;
  };

  return (
    <div
      className="fixed inset-x-0 bottom-3 z-30 pointer-events-none px-3 sm:px-6 flex items-end justify-between gap-3"
      aria-label="Touch driving controls"
    >
      {/* Left Zone: Selectable Slide Pad, Left/Right Buttons, or Tilt Gyro */}
      <div className="pointer-events-auto flex flex-col items-start gap-2">
        <div className="flex bg-[#0d1017]/90 border border-zinc-700 rounded p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => onChangeSteerMode('slide')}
            className={`px-2 py-1 rounded cursor-pointer whitespace-nowrap ${
              steerMode === 'slide' ? 'bg-zinc-100 text-zinc-950 font-semibold' : 'text-zinc-300'
            }`}
          >
            Slide Pad
          </button>
          <button
            type="button"
            onClick={() => onChangeSteerMode('buttons')}
            className={`px-2 py-1 rounded cursor-pointer whitespace-nowrap ${
              steerMode === 'buttons' ? 'bg-zinc-100 text-zinc-950 font-semibold' : 'text-zinc-300'
            }`}
          >
            Buttons
          </button>
          <button
            type="button"
            onClick={() => void handleSelectTilt()}
            className={`px-2 py-1 rounded cursor-pointer whitespace-nowrap ${
              steerMode === 'tilt' ? 'bg-zinc-100 text-zinc-950 font-semibold' : 'text-zinc-300'
            }`}
          >
            Tilt
          </button>
        </div>

        {steerMode === 'slide' ? (
          <div
            ref={padRef}
            role="slider"
            aria-label="Proportional lean slide pad"
            aria-valuemin={-100}
            aria-valuemax={100}
            aria-valuenow={0}
            tabIndex={-1}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              activePointerId.current = e.pointerId;
              updateSlideSteer(e.clientX);
            }}
            onPointerMove={(e) => {
              if (activePointerId.current === e.pointerId) {
                updateSlideSteer(e.clientX);
              }
            }}
            onPointerUp={resetSlideSteer}
            onPointerCancel={resetSlideSteer}
            className="w-[164px] h-[64px] rounded-md bg-[#0e1118]/85 border border-zinc-700 relative flex items-center justify-center touch-none select-none"
          >
            <span className="absolute left-3 text-xs font-display text-zinc-400">L</span>
            <span className="absolute right-3 text-xs font-display text-zinc-400">R</span>
            <div className="w-[120px] h-1 bg-zinc-700 rounded-full" />
            <div
              ref={knobRef}
              className="absolute w-11 h-11 rounded-md bg-red-600 border-2 border-white/80 shadow-md transition-transform duration-75"
            />
          </div>
        ) : steerMode === 'tilt' ? (
          <div className="w-[176px] rounded-md bg-[#0e1118]/90 border border-zinc-700 p-2 flex flex-col gap-1.5 select-none">
            {gyroStatus === 'needs_permission' ? (
              <button
                type="button"
                onClick={() => void requestMotionPermissionIfNeeded()}
                className="w-full py-2 px-2 rounded bg-amber-500 text-zinc-950 font-display text-[11px] font-bold cursor-pointer"
              >
                TAP TO ENABLE GYRO
              </button>
            ) : gyroStatus === 'denied' || gyroStatus === 'unavailable' ? (
              <div className="text-[10px] leading-tight text-amber-300 text-center py-1">
                {gyroStatus === 'denied'
                  ? 'Motion access blocked — allow sensors or switch to Slide/Buttons.'
                  : 'No gyro sensor detected — use Slide Pad or Buttons.'}
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between text-[10px] text-zinc-400 font-mono-num leading-none">
                  <span>TILT PHONE</span>
                  <span ref={tiltDegRef} className="text-zinc-200 font-semibold">
                    0°
                  </span>
                </div>
                <div className="h-6 rounded bg-zinc-950/90 border border-zinc-800 relative flex items-center justify-center">
                  <span className="absolute left-2 text-[10px] font-display text-zinc-500">L</span>
                  <span className="absolute right-2 text-[10px] font-display text-zinc-500">R</span>
                  <div className="w-[124px] h-1 bg-zinc-700 rounded-full" />
                  <div className="absolute w-0.5 h-3 bg-zinc-500" />
                  <div
                    ref={tiltKnobRef}
                    className="absolute w-4 h-4 rounded-full bg-red-500 border border-white shadow"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleRecenterTilt}
                    className="flex-1 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[10px] font-semibold cursor-pointer"
                  >
                    Zero
                  </button>
                  <button
                    type="button"
                    onClick={() => setInvertTilt((v) => !v)}
                    className={`px-2 py-1 rounded text-[10px] font-semibold cursor-pointer border ${
                      invertTilt
                        ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                        : 'bg-zinc-800 border-zinc-700 text-zinc-300'
                    }`}
                  >
                    Flip
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="flex gap-2">
            <button
              type="button"
              aria-label="Lean Left"
              onPointerDown={() => setSteerButton(-1)}
              onPointerUp={() => setSteerButton(0)}
              onPointerLeave={() => setSteerButton(0)}
              onPointerCancel={() => setSteerButton(0)}
              className="w-16 h-16 rounded-md bg-[#0e1118]/85 active:bg-red-600 border border-zinc-700 text-white font-display text-lg font-bold"
            >
              ◄
            </button>
            <button
              type="button"
              aria-label="Lean Right"
              onPointerDown={() => setSteerButton(1)}
              onPointerUp={() => setSteerButton(0)}
              onPointerLeave={() => setSteerButton(0)}
              onPointerCancel={() => setSteerButton(0)}
              className="w-16 h-16 rounded-md bg-[#0e1118]/85 active:bg-red-600 border border-zinc-700 text-white font-display text-lg font-bold"
            >
              ►
            </button>
          </div>
        )}
      </div>

      {/* Right Zone: Shift, Brake & Throttle */}
      <div className="pointer-events-auto flex items-end gap-2">
        {!autoShift && (
          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              aria-label="Shift Up"
              onPointerDown={() => triggerShift('up')}
              className="w-12 h-11 rounded bg-[#0e1118]/90 active:bg-amber-500 border border-zinc-700 text-zinc-100 font-display text-xs font-bold"
            >
              G+
            </button>
            <button
              type="button"
              aria-label="Shift Down"
              onPointerDown={() => triggerShift('down')}
              className="w-12 h-11 rounded bg-[#0e1118]/90 active:bg-amber-500 border border-zinc-700 text-zinc-100 font-display text-xs font-bold"
            >
              G-
            </button>
          </div>
        )}

        <button
          type="button"
          aria-label="Front Brake"
          onPointerDown={() => setPedal('frontBrake', 1)}
          onPointerUp={() => setPedal('frontBrake', 0)}
          onPointerLeave={() => setPedal('frontBrake', 0)}
          onPointerCancel={() => setPedal('frontBrake', 0)}
          className="w-16 h-16 rounded-md bg-red-950/85 active:bg-red-600 border border-red-500/70 text-red-100 font-display text-xs font-bold"
        >
          BRAKE
        </button>

        <button
          type="button"
          aria-label="Throttle"
          onPointerDown={() => setPedal('throttle', 1)}
          onPointerUp={() => setPedal('throttle', 0)}
          onPointerLeave={() => setPedal('throttle', 0)}
          onPointerCancel={() => setPedal('throttle', 0)}
          className="w-16 h-20 rounded-md bg-emerald-950/85 active:bg-emerald-600 border border-emerald-500/70 text-emerald-100 font-display text-xs font-bold"
        >
          GAS
        </button>
      </div>
    </div>
  );
}
