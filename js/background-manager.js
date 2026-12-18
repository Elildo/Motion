/**
 * BackgroundManager
 * Independent animatable canvas background supporting solid color, linear/radial/conic gradients,
 * transparency, image backdrop, lock, and export visibility controls.
 */

export const BACKGROUND_OBJECT_ID = '__background__';

export class BackgroundManager {
  constructor(keyframeEngine) {
    this.keyframeEngine = keyframeEngine;
    this.reset();
  }

  reset() {
    this.state = {
      mode: 'gradient', // 'solid' | 'gradient' | 'transparent' | 'image'
      color: '#0f172a',
      gradientType: 'radial', // 'linear' | 'radial'
      gradientAngle: 135,
      gradientCx: 50,
      gradientCy: 42,
      gradientR: 75,
      gradientStops: [
        { offset: 0, color: '#1e293b', opacity: 1 },
        { offset: 100, color: '#090d16', opacity: 1 },
      ],
      opacity: 1,
      imageDataUrl: '',
      imageFit: 'cover', // 'cover' | 'contain' | 'stretch'
      locked: false,
      hideOnExport: false,
      exportTransparent: false,
    };
  }

  evaluateAt(frame) {
    const s = { ...this.state };
    const kf = this.keyframeEngine;
    s.color = kf.evaluateProperty(BACKGROUND_OBJECT_ID, 'bgColor', frame, s.color);
    s.gradientAngle = kf.evaluateProperty(BACKGROUND_OBJECT_ID, 'bgGradientAngle', frame, s.gradientAngle);
    s.gradientStops = kf.evaluateProperty(BACKGROUND_OBJECT_ID, 'bgGradientStops', frame, s.gradientStops);
    s.opacity = kf.evaluateProperty(BACKGROUND_OBJECT_ID, 'bgOpacity', frame, s.opacity);
    return s;
  }

  setProperty(key, value) {
    if (this.state.locked && key !== 'locked') return false;
    this.state[key] = value;
    return true;
  }

  serialize() {
    return JSON.parse(JSON.stringify(this.state));
  }

  deserialize(data) {
    this.reset();
    if (!data || typeof data !== 'object') return;
    Object.assign(this.state, data);
  }
}
