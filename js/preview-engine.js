/**
 * PreviewEngine
 * requestAnimationFrame interactive playback with Play, Pause, Stop, Prev/Next Frame,
 * Start/End, Loop, Reverse, Ping-Pong, Speed multiplier, and real measured FPS counter.
 */

export class PreviewEngine {
  constructor(projectManager, svgRenderer, onTick) {
    this.pm = projectManager;
    this.renderer = svgRenderer;
    this.onTick = onTick;

    this.playing = false;
    this.loop = true;
    this.reverse = false;
    this.pingPong = false;
    this.speed = 1;

    this._direction = 1;
    this._rafId = null;
    this._lastTime = 0;
    this._floatFrame = 0;

    // Measured FPS tracker
    this._fpsSamples = [];
    this.measuredFps = 0;
  }

  play() {
    if (this.playing) return;
    if (this._rafId) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    this.playing = true;
    this._floatFrame = this.pm.currentFrame;
    this._direction = this.reverse ? -1 : 1;
    this._lastTime = performance.now();
    this._fpsSamples = [];
    this._loopTick(this._lastTime);
    this.onTick?.({ type: 'state', playing: true, measuredFps: this.measuredFps });
  }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    if (this._rafId) cancelAnimationFrame(this._rafId);
    this._rafId = null;
    this.pm.setFrame(Math.round(this._floatFrame));
    this.renderer.renderFrame(this.pm.currentFrame, true);
    this.onTick?.({ type: 'state', playing: false, measuredFps: 0 });
  }

  togglePlay() {
    if (this.playing) this.pause();
    else this.play();
  }

  stop() {
    this.pause();
    const target = this.reverse ? this.pm.config.endFrame : this.pm.config.startFrame;
    this._floatFrame = target;
    this.pm.setFrame(target);
    this.renderer.renderFrame(target, true);
    this.onTick?.({ type: 'frame', frame: target, playing: false, measuredFps: 0 });
  }

  stepFrame(delta) {
    if (this.playing) this.pause();
    const { startFrame, endFrame } = this.pm.config;
    const next = Math.max(startFrame, Math.min(endFrame, Math.round(this.pm.currentFrame) + delta));
    this._floatFrame = next;
    this.pm.setFrame(next);
    this.renderer.renderFrame(next, true);
    this.onTick?.({ type: 'frame', frame: next, playing: false, measuredFps: 0 });
  }

  goToStart() {
    if (this.playing) this.pause();
    this._floatFrame = this.pm.config.startFrame;
    this.pm.setFrame(this.pm.config.startFrame);
    this.renderer.renderFrame(this.pm.currentFrame, true);
    this.onTick?.({ type: 'frame', frame: this.pm.currentFrame, playing: false, measuredFps: 0 });
  }

  goToEnd() {
    if (this.playing) this.pause();
    this._floatFrame = this.pm.config.endFrame;
    this.pm.setFrame(this.pm.config.endFrame);
    this.renderer.renderFrame(this.pm.currentFrame, true);
    this.onTick?.({ type: 'frame', frame: this.pm.currentFrame, playing: false, measuredFps: 0 });
  }

  scrubTo(frame) {
    if (this.playing) this.pause();
    const { startFrame, endFrame } = this.pm.config;
    const clamped = Math.max(startFrame, Math.min(endFrame, frame));
    this._floatFrame = clamped;
    this.pm.setFrame(clamped);
    this.renderer.renderFrame(clamped, true);
    this.onTick?.({ type: 'frame', frame: clamped, playing: false, measuredFps: 0 });
  }

  _loopTick(now) {
    if (!this.playing) return;
    const dtMs = Math.min(100, Math.max(0, now - this._lastTime));
    this._lastTime = now;

    if (dtMs > 0) {
      this._fpsSamples.push(1000 / dtMs);
      if (this._fpsSamples.length > 20) this._fpsSamples.shift();
      this.measuredFps = Math.round(
        this._fpsSamples.reduce((a, b) => a + b, 0) / this._fpsSamples.length
      );
    }

    const { fps, startFrame, endFrame } = this.pm.config;
    const span = Math.max(1, endFrame - startFrame);
    const dir = this.pingPong ? this._direction : (this.reverse ? -1 : 1);
    this._floatFrame += (dtMs / 1000) * fps * this.speed * dir;

    if (this._floatFrame > endFrame) {
      if (this.pingPong) {
        this._floatFrame = Math.max(startFrame, Math.min(endFrame, endFrame - (this._floatFrame - endFrame)));
        this._direction = -1;
      } else if (this.loop) {
        this._floatFrame = startFrame + ((this._floatFrame - startFrame) % span);
      } else {
        this.playing = false;
        this._rafId = null;
        this._floatFrame = endFrame;
        this.pm.setFrame(endFrame);
        this.renderer.renderFrame(endFrame, true);
        this.onTick?.({ type: 'state', playing: false, measuredFps: 0 });
        return;
      }
    } else if (this._floatFrame < startFrame) {
      if (this.pingPong) {
        this._floatFrame = Math.max(startFrame, Math.min(endFrame, startFrame + (startFrame - this._floatFrame)));
        this._direction = 1;
      } else if (this.loop) {
        this._floatFrame = endFrame - ((startFrame - this._floatFrame) % span);
      } else {
        this.playing = false;
        this._rafId = null;
        this._floatFrame = startFrame;
        this.pm.setFrame(startFrame);
        this.renderer.renderFrame(startFrame, true);
        this.onTick?.({ type: 'state', playing: false, measuredFps: 0 });
        return;
      }
    }

    if (typeof this.pm.setFrameSilent === 'function') {
      this.pm.setFrameSilent(this._floatFrame);
    } else {
      this.pm.currentFrame = Math.max(startFrame, Math.min(endFrame, this._floatFrame));
    }
    this.renderer.renderFrame(this._floatFrame, false);
    this.onTick?.({
      type: 'tick',
      frame: this._floatFrame,
      playing: true,
      measuredFps: this.measuredFps,
    });

    this._rafId = requestAnimationFrame((t) => this._loopTick(t));
  }
}
