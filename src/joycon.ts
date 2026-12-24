import type { HandSide, PunchType } from './types';

// Minimal strict TypeScript interfaces for WebHID (supported in Chrome, Edge, Brave, Opera)
interface WebHidDeviceFilter {
  vendorId?: number;
  productId?: number;
}

interface WebHidInputReportEvent extends Event {
  readonly device: WebHidDevice;
  readonly reportId: number;
  readonly data: DataView;
}

interface WebHidDevice {
  readonly opened: boolean;
  readonly vendorId: number;
  readonly productId: number;
  readonly productName: string;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: BufferSource): Promise<void>;
  addEventListener(
    type: 'inputreport',
    listener: (ev: WebHidInputReportEvent) => void
  ): void;
}

interface WebHidDisconnectEvent extends Event {
  readonly device: WebHidDevice;
}

interface WebHidApi {
  getDevices(): Promise<WebHidDevice[]>;
  requestDevice(options: { filters: WebHidDeviceFilter[] }): Promise<WebHidDevice[]>;
  addEventListener(
    type: 'disconnect',
    listener: (ev: WebHidDisconnectEvent) => void
  ): void;
}

const NINTENDO_VENDOR_ID = 0x057e;
const PID_JOYCON_L = 0x2006;
const PID_JOYCON_R = 0x2007;
const PID_PRO_CONTROLLER = 0x2009;
const PID_CHARGING_GRIP = 0x200e;

// Neutral rumble frame (8 bytes) per Switch HID specification
const NEUTRAL_RUMBLE = new Uint8Array([0x00, 0x01, 0x40, 0x40, 0x00, 0x01, 0x40, 0x40]);

export type JoyConSensitivity = 'light' | 'standard' | 'heavy';

export interface JoyConHandTelemetry {
  connected: boolean;
  mode: 'none' | 'webhid-imu' | 'gamepad';
  productName: string;
  dynAccelG: number; // instantaneous dynamic linear acceleration in G
  pitchRad: number;
  rollRad: number;
  stickX: number; // -1..+1
  stickY: number; // -1..+1 (up is +1, down is -1)
  squatButtonHeld: boolean;
  slipDir: -1 | 0 | 1;
}

export interface JoyConPunchEvent {
  side: HandSide;
  punchType: PunchType;
  peakAccelG: number;
  mappedSpeedMps: number;
  strictAngleClassified: PunchType;
}

interface ImuTrackerState {
  initialized: boolean;
  gravX: number;
  gravY: number;
  gravZ: number;
  captureActive: boolean;
  captureStartMs: number;
  peakG: number;
  peakUpwardG: number;
  peakYawDps: number;
  peakLateralG: number;
  cooldownUntilMs: number;
  // Physical squat dip detector
  downwardImpulseMs: number;
}

interface HidControllerEntry {
  device: WebHidDevice;
  side: HandSide;
  packetCounter: number;
  rumbleStopTimer: number | null;
  imu: ImuTrackerState;
  prevSharedBtns: number;
  btnCooldownUntilMs: number;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function createImuTracker(): ImuTrackerState {
  return {
    initialized: false,
    gravX: 0,
    gravY: 0,
    gravZ: 1,
    captureActive: false,
    captureStartMs: 0,
    peakG: 0,
    peakUpwardG: 0,
    peakYawDps: 0,
    peakLateralG: 0,
    cooldownUntilMs: 0,
    downwardImpulseMs: 0,
  };
}

/**
 * Encodes an 8-byte Nintendo Switch Joy-Con HD Rumble payload.
 * Uses vibrant mid-band (~160 Hz / 80 Hz) punch feedback scaled by amplitude [0..1].
 */
function encodeJoyConRumble(amplitude: number): Uint8Array {
  const clamped = Math.max(0, Math.min(1, amplitude));
  if (clamped < 0.04) {
    return NEUTRAL_RUMBLE;
  }
  // Standard well-tested Switch linear resonant actuator byte encoding (~160Hz high / ~80Hz low)
  const hfAmp = Math.min(0xc8, Math.round(0x28 + clamped * 0x96)) & 0xfe;
  const lfAmp = Math.min(0x72, Math.round(0x44 + clamped * 0x2c));
  const packet = new Uint8Array([
    0x74, // high-band frequency ~160 Hz
    hfAmp, // high-band amplitude
    0x3a, // low-band frequency ~80 Hz
    lfAmp, // low-band amplitude
    0x74,
    hfAmp,
    0x3a,
    lfAmp,
  ]);
  return packet;
}

export class JoyConManager {
  private readonly hidControllers = new Map<HandSide, HidControllerEntry>();

  public readonly telemetry: Record<HandSide, JoyConHandTelemetry> = {
    left: this.createEmptyTelemetry(),
    right: this.createEmptyTelemetry(),
  };

  public sensitivity: JoyConSensitivity = 'standard';
  /**
   * When true (default, like Nintendo Switch Fitness Boxing), punches thrown on time with
   * the matching hand gently assist hook/uppercut classification when moderate lateral/upward
   * motion is present, while still measuring real physical G-force power.
   */
  public smartAngleAssist = true;

  // Gamepad API edge-detection state
  private prevGamepadButtons = new Map<number, boolean[]>();
  private prevStickPunchLatch: Record<HandSide, boolean> = { left: false, right: false };
  private physicalSquatHoldUntilMs = 0;

  public onPunch?: (ev: JoyConPunchEvent) => void;
  public onCalibrateRequested?: () => void;
  public onPauseOrStartRequested?: () => void;
  public onConnectionChange?: () => void;

  constructor() {
    this.initWebHidAutoReconnect();
    this.initGamepadListeners();
  }

  private createEmptyTelemetry(): JoyConHandTelemetry {
    return {
      connected: false,
      mode: 'none',
      productName: 'Not Connected',
      dynAccelG: 0,
      pitchRad: 0,
      rollRad: 0,
      stickX: 0,
      stickY: 0,
      squatButtonHeld: false,
      slipDir: 0,
    };
  }

  private getWebHid(): WebHidApi | null {
    if (typeof navigator === 'undefined' || !('hid' in navigator)) {
      return null;
    }
    return (navigator as unknown as { hid: WebHidApi }).hid;
  }

  public isWebHidSupported(): boolean {
    return this.getWebHid() !== null;
  }

  public hasAnyConnected(): boolean {
    return this.telemetry.left.connected || this.telemetry.right.connected;
  }

  public getConnectedSummary(): string {
    const l = this.telemetry.left;
    const r = this.telemetry.right;
    if (l.connected && r.connected) {
      const modeTag =
        l.mode === 'webhid-imu' || r.mode === 'webhid-imu' ? 'Motion IMU' : 'Gamepad';
      return `Joy-Con L+R (${modeTag})`;
    }
    if (l.connected) return `Joy-Con L (${l.mode === 'webhid-imu' ? 'IMU' : 'Pad'})`;
    if (r.connected) return `Joy-Con R (${r.mode === 'webhid-imu' ? 'IMU' : 'Pad'})`;
    return 'No Joy-Con';
  }

  private initWebHidAutoReconnect(): void {
    const hid = this.getWebHid();
    if (!hid) return;

    // Re-open any Bluetooth Joy-Cons already granted permission in this origin
    void hid
      .getDevices()
      .then(async (devices) => {
        for (const dev of devices) {
          if (dev.vendorId === NINTENDO_VENDOR_ID) {
            await this.attachHidDevice(dev);
          }
        }
      })
      .catch(() => {
        // Ignore auto-reconnect failures
      });

    hid.addEventListener('disconnect', (ev) => {
      for (const [side, entry] of this.hidControllers.entries()) {
        if (entry.device === ev.device) {
          this.hidControllers.delete(side);
          this.telemetry[side] = this.createEmptyTelemetry();
          this.onConnectionChange?.();
        }
      }
    });
  }

  private initGamepadListeners(): void {
    window.addEventListener('gamepadconnected', () => {
      this.pollStandardGamepads(performance.now());
      this.onConnectionChange?.();
    });
    window.addEventListener('gamepaddisconnected', () => {
      this.pollStandardGamepads(performance.now());
      this.onConnectionChange?.();
    });
  }

  /**
   * Opens the browser WebHID Bluetooth device chooser filtered to Nintendo Switch Joy-Cons.
   * Users can pair Joy-Con (L), Joy-Con (R), or both sequentially.
   */
  public async requestPairJoyCon(preferredSide?: HandSide): Promise<HandSide | null> {
    const hid = this.getWebHid();
    if (!hid) {
      throw new Error(
        'WebHID Motion is supported in Chrome, Edge, Brave, and Opera over HTTPS. In Firefox/Safari, pair your Joy-Cons via OS Bluetooth to use Standard Gamepad mode automatically.'
      );
    }

    const filters: WebHidDeviceFilter[] =
      preferredSide === 'left'
        ? [
            { vendorId: NINTENDO_VENDOR_ID, productId: PID_JOYCON_L },
            { vendorId: NINTENDO_VENDOR_ID, productId: PID_PRO_CONTROLLER },
          ]
        : preferredSide === 'right'
          ? [
              { vendorId: NINTENDO_VENDOR_ID, productId: PID_JOYCON_R },
              { vendorId: NINTENDO_VENDOR_ID, productId: PID_PRO_CONTROLLER },
            ]
          : [
              { vendorId: NINTENDO_VENDOR_ID, productId: PID_JOYCON_L },
              { vendorId: NINTENDO_VENDOR_ID, productId: PID_JOYCON_R },
              { vendorId: NINTENDO_VENDOR_ID, productId: PID_CHARGING_GRIP },
              { vendorId: NINTENDO_VENDOR_ID, productId: PID_PRO_CONTROLLER },
            ];

    const selected = await hid.requestDevice({ filters });
    if (!selected || selected.length === 0) return null;

    let lastSide: HandSide | null = null;
    for (const dev of selected) {
      lastSide = await this.attachHidDevice(dev, preferredSide);
    }
    return lastSide;
  }

  private inferSideFromDevice(dev: WebHidDevice, fallback?: HandSide): HandSide {
    if (dev.productId === PID_JOYCON_L) return 'left';
    if (dev.productId === PID_JOYCON_R) return 'right';
    const lower = (dev.productName || '').toLowerCase();
    if (lower.includes('(l)') || lower.includes('left')) return 'left';
    if (lower.includes('(r)') || lower.includes('right')) return 'right';
    if (fallback) return fallback;
    return this.hidControllers.has('left') ? 'right' : 'left';
  }

  private async attachHidDevice(
    dev: WebHidDevice,
    preferredSide?: HandSide
  ): Promise<HandSide> {
    const side = this.inferSideFromDevice(dev, preferredSide);

    if (!dev.opened) {
      await dev.open();
    }

    const entry: HidControllerEntry = {
      device: dev,
      side,
      packetCounter: 0,
      rumbleStopTimer: null,
      imu: createImuTracker(),
      prevSharedBtns: 0,
      btnCooldownUntilMs: 0,
    };
    this.hidControllers.set(side, entry);

    this.telemetry[side] = {
      connected: true,
      mode: 'webhid-imu',
      productName: dev.productName || (side === 'left' ? 'Joy-Con (L)' : 'Joy-Con (R)'),
      dynAccelG: 0,
      pitchRad: 0,
      rollRad: 0,
      stickX: 0,
      stickY: 0,
      squatButtonHeld: false,
      slipDir: 0,
    };

    dev.addEventListener('inputreport', (ev) => this.handleHidInputReport(entry, ev));

    // Configure 6-axis IMU (0x40), HD Rumble (0x48), 60Hz Full Report Mode (0x03 -> 0x30), and Player LED (0x30)
    await this.sendSubcommand(entry, 0x40, [0x01]);
    await sleepMs(40);
    await this.sendSubcommand(entry, 0x48, [0x01]);
    await sleepMs(40);
    await this.sendSubcommand(entry, 0x03, [0x30]);
    await sleepMs(40);
    await this.sendSubcommand(entry, 0x30, [side === 'left' ? 0x01 : 0x02]);

    // Give a brief welcome rumble confirmation pulse!
    this.pulseRumble(side, 0.55, 80);
    this.onConnectionChange?.();
    return side;
  }

  private async sendSubcommand(
    entry: HidControllerEntry,
    subcommand: number,
    args: number[]
  ): Promise<void> {
    const payload = new Uint8Array(48);
    payload[0] = entry.packetCounter & 0x0f;
    entry.packetCounter = (entry.packetCounter + 1) & 0x0f;
    payload.set(NEUTRAL_RUMBLE, 1);
    payload[9] = subcommand;
    for (let i = 0; i < args.length && 10 + i < payload.length; i++) {
      payload[10 + i] = args[i];
    }
    try {
      await entry.device.sendReport(0x01, payload);
    } catch {
      // Ignore transient Bluetooth HID queue busy errors
    }
  }

  /**
   * Sends an HD Rumble pulse to a WebHID Joy-Con or falls back to Gamepad vibrationActuator.
   */
  public pulseRumble(side: HandSide, intensity: number, durationMs: number): void {
    const entry = this.hidControllers.get(side);
    if (entry && entry.device.opened) {
      const rumbleBytes = encodeJoyConRumble(intensity);
      const packet = new Uint8Array(10);
      packet[0] = entry.packetCounter & 0x0f;
      entry.packetCounter = (entry.packetCounter + 1) & 0x0f;
      packet.set(rumbleBytes, 1);

      void entry.device.sendReport(0x10, packet).catch(() => {});

      if (entry.rumbleStopTimer !== null) {
        window.clearTimeout(entry.rumbleStopTimer);
      }
      entry.rumbleStopTimer = window.setTimeout(() => {
        const stopPacket = new Uint8Array(10);
        stopPacket[0] = entry.packetCounter & 0x0f;
        entry.packetCounter = (entry.packetCounter + 1) & 0x0f;
        stopPacket.set(NEUTRAL_RUMBLE, 1);
        void entry.device.sendReport(0x10, stopPacket).catch(() => {});
        entry.rumbleStopTimer = null;
      }, Math.max(30, durationMs));
      return;
    }

    // Standard Gamepad API vibration fallback
    if (typeof navigator !== 'undefined' && navigator.getGamepads) {
      const pads = navigator.getGamepads();
      for (const pad of pads) {
        if (!pad) continue;
        const vib = (
          pad as unknown as {
            vibrationActuator?: {
              playEffect?: (
                t: string,
                p: { duration: number; strongMagnitude: number; weakMagnitude: number }
              ) => Promise<string>;
            };
          }
        ).vibrationActuator;
        if (vib?.playEffect) {
          const c = Math.max(0.08, Math.min(1, intensity));
          void vib.playEffect('dual-rumble', {
            duration: durationMs,
            strongMagnitude: c,
            weakMagnitude: c * 0.8,
          });
        }
      }
    }
  }

  private getThresholdG(): number {
    if (this.sensitivity === 'light') return 1.08;
    if (this.sensitivity === 'heavy') return 1.85;
    return 1.42;
  }

  private handleHidInputReport(entry: HidControllerEntry, ev: WebHidInputReportEvent): void {
    const { reportId, data } = ev;
    const side = entry.side;
    const tel = this.telemetry[side];

    // Simple HID mode 0x3F fallback (before 0x30 full IMU stream starts)
    if (reportId === 0x3f && data.byteLength >= 3) {
      const b1 = data.getUint8(0);
      if (b1 & 0x0f) {
        this.emitPunch(side, 'straight', 2.4);
      }
      return;
    }

    // Standard 60Hz Full IMU + Button report (0x30)
    if (reportId !== 0x30 || data.byteLength < 48) return;

    const rightBtns = data.getUint8(2);
    const sharedBtns = data.getUint8(3);
    const leftBtns = data.getUint8(4);

    // Parse 12-bit analog stick for the matching Joy-Con
    let rawStickX = 2048;
    let rawStickY = 2048;
    if (side === 'left') {
      const b0 = data.getUint8(5);
      const b1 = data.getUint8(6);
      const b2 = data.getUint8(7);
      rawStickX = b0 | ((b1 & 0x0f) << 8);
      rawStickY = (b1 >> 4) | (b2 << 4);
    } else {
      const b0 = data.getUint8(8);
      const b1 = data.getUint8(9);
      const b2 = data.getUint8(10);
      rawStickX = b0 | ((b1 & 0x0f) << 8);
      rawStickY = (b1 >> 4) | (b2 << 4);
    }

    // Normalize 12-bit stick (typical Joy-Con center ~2048, range ~700..3300)
    const normX = Math.max(-1, Math.min(1, (rawStickX - 2048) / 1150));
    const normY = Math.max(-1, Math.min(1, (rawStickY - 2048) / 1150));
    tel.stickX = Math.abs(normX) > 0.24 ? normX : 0;
    tel.stickY = Math.abs(normY) > 0.24 ? normY : 0;

    // Stance Dodges via Stick OR Shoulder Triggers (ZL/ZR = Squat, L/R or Stick X = Slip)
    const zlHeld = (leftBtns & 0x80) !== 0;
    const lHeld = (leftBtns & 0x40) !== 0;
    const zrHeld = (rightBtns & 0x80) !== 0;
    const rHeld = (rightBtns & 0x40) !== 0;

    tel.squatButtonHeld =
      tel.stickY < -0.52 || (side === 'left' ? zlHeld : zrHeld);

    if (tel.stickX < -0.52 || (side === 'left' && lHeld)) {
      tel.slipDir = -1;
    } else if (tel.stickX > 0.52 || (side === 'right' && rHeld)) {
      tel.slipDir = 1;
    } else {
      tel.slipDir = 0;
    }

    // Plus (0x02) -> Pause/Start, Minus (0x01) -> Calibrate (rising edge, separate cooldown from IMU)
    const prevShared = entry.prevSharedBtns;
    entry.prevSharedBtns = sharedBtns;
    const plusJustPressed = (sharedBtns & 0x02) !== 0 && (prevShared & 0x02) === 0;
    const minusJustPressed = (sharedBtns & 0x01) !== 0 && (prevShared & 0x01) === 0;
    if (plusJustPressed || minusJustPressed) {
      const now = performance.now();
      if (now >= entry.btnCooldownUntilMs) {
        entry.btnCooldownUntilMs = now + 350;
        if (plusJustPressed) {
          this.onPauseOrStartRequested?.();
        } else if (minusJustPressed) {
          this.onCalibrateRequested?.();
        }
      }
    }

    // Process all 3 6-axis IMU frames inside packet (offsets 12, 24, 36 -> 180Hz effective!)
    const nowMs = performance.now();
    for (const offset of [12, 24, 36]) {
      const ax = data.getInt16(offset, true) * 0.000244;
      const ay = data.getInt16(offset + 2, true) * 0.000244;
      const az = data.getInt16(offset + 4, true) * 0.000244;

      const gx = data.getInt16(offset + 6, true) * 0.06103;
      const gy = data.getInt16(offset + 8, true) * 0.06103;
      const gz = data.getInt16(offset + 10, true) * 0.06103;

      this.processImuSample(entry, ax, ay, az, gx, gy, gz, nowMs);
    }
  }

  private processImuSample(
    entry: HidControllerEntry,
    ax: number,
    ay: number,
    az: number,
    gx: number,
    gy: number,
    gz: number,
    nowMs: number
  ): void {
    const imu = entry.imu;
    const tel = this.telemetry[entry.side];

    if (!imu.initialized) {
      imu.gravX = ax;
      imu.gravY = ay;
      imu.gravZ = az;
      imu.initialized = true;
    }

    // Low-pass filter gravity vector slowly when stationary, freeze drift during punch spikes
    const rawMag = Math.hypot(ax, ay, az);
    const alpha = Math.abs(rawMag - 1.0) < 0.35 ? 0.045 : 0.006;
    imu.gravX += (ax - imu.gravX) * alpha;
    imu.gravY += (ay - imu.gravY) * alpha;
    imu.gravZ += (az - imu.gravZ) * alpha;

    // Normalize gravity unit vector ("up" reaction force direction = +gravity vector on accelerometer!)
    const gLen = Math.max(0.25, Math.hypot(imu.gravX, imu.gravY, imu.gravZ));
    const upX = imu.gravX / gLen;
    const upY = imu.gravY / gLen;
    const upZ = imu.gravZ / gLen;

    // Update live 3D glove pitch/roll orientation so on-screen gloves mirror player's hands
    tel.pitchRad = Math.atan2(upX, Math.hypot(upY, upZ)) * 0.55;
    tel.rollRad = Math.atan2(upY, upZ) * 0.45;

    // Isolate dynamic linear acceleration (removing 1G gravity)
    const dx = ax - imu.gravX;
    const dy = ay - imu.gravY;
    const dz = az - imu.gravZ;
    const dynG = Math.hypot(dx, dy, dz);

    // Smooth UI meter decay
    tel.dynAccelG = Math.max(dynG, tel.dynAccelG * 0.88);

    // Component of dynamic acceleration along world UP (positive when accelerating upward in an uppercut)
    const upwardG = dx * upX + dy * upY + dz * upZ;

    // Detect synchronized dual-hand physical squat drop (both hands dip downward < -0.58G)
    if (upwardG < -0.58) {
      imu.downwardImpulseMs = nowMs;
      const otherSide: HandSide = entry.side === 'left' ? 'right' : 'left';
      const otherEntry = this.hidControllers.get(otherSide);
      if (otherEntry && Math.abs(nowMs - otherEntry.imu.downwardImpulseMs) < 160) {
        this.physicalSquatHoldUntilMs = nowMs + 680;
      }
    }

    // Angular yaw rate around vertical gravity axis (high during horizontal hook swings!)
    const yawDps = Math.abs(gx * upX + gy * upY + gz * upZ);
    const totalGyroDps = Math.hypot(gx, gy, gz);
    const lateralG = Math.sqrt(Math.max(0, dynG * dynG - upwardG * upwardG));

    const thresholdG = this.getThresholdG();

    if (nowMs < imu.cooldownUntilMs) {
      return;
    }

    if (!imu.captureActive) {
      if (dynG >= thresholdG) {
        imu.captureActive = true;
        imu.captureStartMs = nowMs;
        imu.peakG = dynG;
        imu.peakUpwardG = upwardG;
        imu.peakYawDps = Math.max(yawDps, totalGyroDps * 0.55);
        imu.peakLateralG = lateralG;
      }
      return;
    }

    // Accumulate peak kinematics across 24ms swing window for accurate stroke classification
    if (dynG > imu.peakG) imu.peakG = dynG;
    if (upwardG > imu.peakUpwardG) imu.peakUpwardG = upwardG;
    if (yawDps > imu.peakYawDps) imu.peakYawDps = yawDps;
    if (lateralG > imu.peakLateralG) imu.peakLateralG = lateralG;

    if (nowMs - imu.captureStartMs >= 24) {
      imu.captureActive = false;
      imu.cooldownUntilMs = nowMs + 145;

      // Classify punch stroke from IMU kinematics + optional stick directional hint
      let classified: PunchType = 'straight';
      if (tel.stickY < -0.4 || (imu.peakUpwardG > 0.95 && imu.peakUpwardG > imu.peakG * 0.46)) {
        classified = 'uppercut';
      } else if (
        Math.abs(tel.stickX) > 0.4 ||
        imu.peakYawDps > 245 ||
        (totalGyroDps > 340 && imu.peakUpwardG < 0.75)
      ) {
        classified = 'hook';
      }

      this.emitPunch(entry.side, classified, imu.peakG);
    }
  }

  private emitPunch(side: HandSide, strictClassified: PunchType, peakG: number): void {
    // Map physical G-force (1.1G .. 5.5G) to realistic glove speed (3.3 m/s .. 7.6 m/s)
    const mappedSpeedMps = Math.min(7.6, Math.max(3.2, 2.3 + peakG * 0.98));
    this.onPunch?.({
      side,
      punchType: strictClassified,
      peakAccelG: peakG,
      mappedSpeedMps,
      strictAngleClassified: strictClassified,
    });
  }

  /**
   * Polls Standard HTML5 Gamepad API (`navigator.getGamepads()`) every frame as an automatic
   * fallback for Firefox/Safari, OS-combined Joy-Con grips, BetterJoy, or Switch Pro Controllers.
   */
  public pollStandardGamepads(nowMs: number): void {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    const pads = navigator.getGamepads();

    let sawGamepadLeft = false;
    let sawGamepadRight = false;

    for (let idx = 0; idx < pads.length; idx++) {
      const pad = pads[idx];
      if (!pad || !pad.connected) continue;

      const idLower = pad.id.toLowerCase();
      const isSingleLeft =
        idLower.includes('joy-con (l)') || idLower.includes('joy-con l');
      const isSingleRight =
        idLower.includes('joy-con (r)') || idLower.includes('joy-con r');

      // Skip Gamepad polling for a side that already has direct 60Hz WebHID IMU active
      const handleLeft = !this.hidControllers.has('left') && !isSingleRight;
      const handleRight = !this.hidControllers.has('right') && !isSingleLeft;
      if (!handleLeft && !handleRight) continue;

      const prev = this.prevGamepadButtons.get(pad.index) || [];
      const curr = pad.buttons.map((b) => b.pressed);
      const justPressed = (bIdx: number): boolean => Boolean(curr[bIdx] && !prev[bIdx]);
      this.prevGamepadButtons.set(pad.index, curr);

      if (handleLeft) {
        sawGamepadLeft = true;
        const tel = this.telemetry.left;
        tel.connected = true;
        tel.mode = 'gamepad';
        tel.productName = isSingleLeft ? 'Joy-Con (L) Gamepad' : pad.id.slice(0, 24);

        const lx = pad.axes[0] ?? 0;
        const ly = -(pad.axes[1] ?? 0); // +1 up, -1 down
        tel.stickX = Math.abs(lx) > 0.25 ? lx : 0;
        tel.stickY = Math.abs(ly) > 0.25 ? ly : 0;

        // Left Triggers / D-pad / Stick Flicks
        if (justPressed(4) || justPressed(12)) {
          // L bumper or D-Pad Up -> Jab
          this.emitPunch('left', 'straight', 3.1);
        } else if (justPressed(14) || justPressed(15)) {
          // D-Pad Left/Right -> Left Hook
          this.emitPunch('left', 'hook', 3.3);
        } else if (justPressed(13)) {
          // D-Pad Down -> Left Uppercut
          this.emitPunch('left', 'uppercut', 3.4);
        }

        // ZL (button 6) = Squat, Stick X = Slip
        tel.squatButtonHeld = Boolean(curr[6]) || tel.stickY < -0.55;
        tel.slipDir = tel.stickX < -0.5 ? -1 : tel.stickX > 0.5 ? 1 : 0;
      }

      if (handleRight) {
        sawGamepadRight = true;
        const tel = this.telemetry.right;
        tel.connected = true;
        tel.mode = 'gamepad';
        tel.productName = isSingleRight ? 'Joy-Con (R) Gamepad' : pad.id.slice(0, 24);

        const rx = pad.axes[2] ?? (isSingleRight ? pad.axes[0] ?? 0 : 0);
        const ry = -(pad.axes[3] ?? (isSingleRight ? pad.axes[1] ?? 0 : 0));
        tel.stickX = Math.abs(rx) > 0.25 ? rx : 0;
        tel.stickY = Math.abs(ry) > 0.25 ? ry : 0;

        // Face buttons & R bumper: Y/X/R -> Cross, A -> Right Hook, B -> Right Uppercut
        if (justPressed(2) || justPressed(3) || justPressed(5)) {
          this.emitPunch('right', 'straight', 3.2);
        } else if (justPressed(1)) {
          this.emitPunch('right', 'hook', 3.3);
        } else if (justPressed(0)) {
          this.emitPunch('right', 'uppercut', 3.4);
        }

        // Right Stick Flick Punching
        const rMag = Math.hypot(rx, ry);
        if (rMag > 0.78 && !this.prevStickPunchLatch.right) {
          this.prevStickPunchLatch.right = true;
          const pType: PunchType =
            ry < -0.5 ? 'uppercut' : Math.abs(rx) > 0.55 ? 'hook' : 'straight';
          this.emitPunch('right', pType, 3.3);
        } else if (rMag < 0.4) {
          this.prevStickPunchLatch.right = false;
        }

        // ZR (button 7) = Squat
        tel.squatButtonHeld = Boolean(curr[7]) || (isSingleRight && tel.stickY < -0.55);
        if (isSingleRight) {
          tel.slipDir = tel.stickX < -0.5 ? -1 : tel.stickX > 0.5 ? 1 : 0;
        }
      }

      // Plus / Start (button 9) -> Calibrate / Start
      if (justPressed(9)) {
        this.onPauseOrStartRequested?.();
      }
    }

    // Clear disconnected standard gamepads (if not on WebHID)
    if (!this.hidControllers.has('left') && !sawGamepadLeft && this.telemetry.left.mode === 'gamepad') {
      this.telemetry.left = this.createEmptyTelemetry();
    }
    if (!this.hidControllers.has('right') && !sawGamepadRight && this.telemetry.right.mode === 'gamepad') {
      this.telemetry.right = this.createEmptyTelemetry();
    }

    // Decay UI acceleration bars smoothly
    if (nowMs > 0) {
      this.telemetry.left.dynAccelG *= 0.92;
      this.telemetry.right.dynAccelG *= 0.92;
    }
  }

  /**
   * Aggregates Squat & Side-Slip stance state across both Joy-Cons (buttons, sticks, and dual-hand IMU squat dip).
   */
  public getAggregatedDodgeState(nowMs: number): {
    squatActive: boolean;
    slipDir: -1 | 0 | 1;
  } {
    const l = this.telemetry.left;
    const r = this.telemetry.right;

    const squatActive =
      l.squatButtonHeld ||
      r.squatButtonHeld ||
      nowMs < this.physicalSquatHoldUntilMs;

    let slipDir: -1 | 0 | 1 = 0;
    if (l.slipDir !== 0) {
      slipDir = l.slipDir;
    } else if (r.slipDir !== 0) {
      slipDir = r.slipDir;
    }

    return { squatActive, slipDir };
  }
}
