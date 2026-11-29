/**
 * In-memory WebM video replay recorder backed by canvas.captureStream() + MediaRecorder.
 * Gracefully degrades to a no-op if the browser environment lacks captureStream or MediaRecorder.
 */
export class ReplayVideoRecorder {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private activeMimeType = 'video/webm';
  private recording = false;

  public static isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof MediaRecorder !== 'undefined' &&
      typeof HTMLCanvasElement !== 'undefined' &&
      typeof HTMLCanvasElement.prototype.captureStream === 'function'
    );
  }

  public start(canvas: HTMLCanvasElement, fps = 30): boolean {
    this.dispose();
    if (!ReplayVideoRecorder.isSupported()) return false;

    try {
      const stream = canvas.captureStream(fps);
      const preferredTypes = [
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
      ];
      const mimeType =
        preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) ?? 'video/webm';

      const recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: 3_500_000,
      });

      this.chunks = [];
      this.activeMimeType = mimeType;
      this.stream = stream;
      this.recorder = recorder;

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          this.chunks.push(ev.data);
          // Cap in-memory buffer (~240 chunks = ~4 min at 1s timeslice)
          if (this.chunks.length > 240) {
            this.chunks.shift();
          }
        }
      };

      recorder.start(1000);
      this.recording = true;
      return true;
    } catch {
      this.dispose();
      return false;
    }
  }

  public isRecording(): boolean {
    return this.recording;
  }

  public async stop(): Promise<Blob | null> {
    if (!this.recorder || !this.recording) {
      if (this.chunks.length > 0) {
        return new Blob(this.chunks, { type: this.activeMimeType });
      }
      return null;
    }

    const rec = this.recorder;
    this.recording = false;

    return new Promise<Blob | null>((resolve) => {
      const finalize = () => {
        const blob =
          this.chunks.length > 0 ? new Blob(this.chunks, { type: this.activeMimeType }) : null;
        this.stopStreamTracks();
        this.recorder = null;
        resolve(blob);
      };

      rec.onstop = finalize;
      rec.onerror = finalize;

      try {
        if (rec.state !== 'inactive') {
          rec.stop();
        } else {
          finalize();
        }
      } catch {
        finalize();
      }
    });
  }

  private stopStreamTracks(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
  }

  public dispose(): void {
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {
        // Ignore stop errors during teardown
      }
    }
    this.stopStreamTracks();
    this.recorder = null;
    this.chunks = [];
    this.recording = false;
  }
}

export function downloadWebmClip(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.endsWith('.webm') ? filename : `${filename}.webm`;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
