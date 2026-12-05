// AudioManager — every sound synthesized with Web Audio
export class AudioManager {
  constructor(volume) { this.ctx = null; this.master = null; this.noiseBuf = null; this.volume = volume; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { this.ctx = new AC(); } catch (e) { this.ctx = null; return; }
    this.master = this.ctx.createGain(); this.master.gain.value = this.volume;
    const comp = this.ctx.createDynamicsCompressor(); comp.threshold.value = -12; comp.ratio.value = 6;
    this.master.connect(comp); comp.connect(this.ctx.destination);
    const len = Math.floor(this.ctx.sampleRate);
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }
  setVolume(v) { this.volume = v; if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02); }
  noise(t, dur, o) {
    const c = this.ctx, src = c.createBufferSource(); src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = o.filter || 'bandpass';
    f.frequency.setValueAtTime(o.freq || 1000, t);
    if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(o.freqEnd, t + dur);
    f.Q.value = o.q === undefined ? 1 : o.q;
    const g = c.createGain(), peak = Math.max(0.0002, (o.gain === undefined ? 0.5 : o.gain) * (o.vol === undefined ? 1 : o.vol));
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + (o.attack || 0.003));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random() * Math.max(0, 0.95 - dur)); src.stop(t + dur + 0.03);
  }
  tone(t, dur, o) {
    const c = this.ctx, osc = c.createOscillator(); osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.freq || 440, t);
    if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(o.freqEnd, t + dur);
    const g = c.createGain(), peak = Math.max(0.0002, (o.gain === undefined ? 0.3 : o.gain) * (o.vol === undefined ? 1 : o.vol));
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + (o.attack || 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = osc;
    if (o.lp) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; osc.connect(f); node = f; }
    node.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.03);
  }
  play(name, vol = 1) {
    if (!this.ctx || !this.noiseBuf || this.ctx.state === 'closed') return;
    const t = this.ctx.currentTime + 0.005;
    switch (name) {
      case 'pistol':
        this.noise(t, 0.16, { filter: 'bandpass', freq: 2400, freqEnd: 500, q: 0.8, gain: 0.75, vol });
        this.tone(t, 0.11, { type: 'square', freq: 240, freqEnd: 60, gain: 0.22, vol, lp: 1800 }); break;
      case 'rifle':
        this.noise(t, 0.08, { filter: 'highpass', freq: 1100, gain: 0.5, vol });
        this.noise(t, 0.13, { filter: 'lowpass', freq: 2000, freqEnd: 300, gain: 0.55, vol });
        this.tone(t, 0.07, { type: 'sawtooth', freq: 170, freqEnd: 50, gain: 0.18, vol, lp: 1200 }); break;
      case 'shotgun':
        this.noise(t, 0.5, { filter: 'lowpass', freq: 3500, freqEnd: 180, gain: 0.95, vol });
        this.tone(t, 0.28, { type: 'sine', freq: 115, freqEnd: 32, gain: 0.7, vol });
        this.noise(t + 0.3, 0.06, { filter: 'bandpass', freq: 1800, q: 2, gain: 0.25, vol });
        this.noise(t + 0.42, 0.07, { filter: 'bandpass', freq: 1300, q: 2, gain: 0.28, vol }); break;
      case 'reload':
        this.tone(t, 0.04, { type: 'square', freq: 1300, gain: 0.12, vol, lp: 3000 });
        this.noise(t + 0.05, 0.08, { filter: 'bandpass', freq: 2500, q: 3, gain: 0.22, vol }); break;
      case 'reloadEnd':
        this.noise(t, 0.05, { filter: 'bandpass', freq: 3200, q: 4, gain: 0.3, vol });
        this.tone(t + 0.07, 0.05, { type: 'square', freq: 1900, gain: 0.12, vol, lp: 4000 }); break;
      case 'empty': this.tone(t, 0.035, { type: 'square', freq: 2200, gain: 0.1, vol, lp: 5000 }); break;
      case 'switch':
        this.noise(t, 0.07, { filter: 'highpass', freq: 2500, gain: 0.18, vol });
        this.tone(t + 0.04, 0.05, { type: 'triangle', freq: 700, gain: 0.1, vol }); break;
      case 'hit': this.tone(t, 0.07, { type: 'triangle', freq: 950, freqEnd: 520, gain: 0.22, vol }); break;
      case 'headshot':
        this.tone(t, 0.09, { type: 'triangle', freq: 1600, freqEnd: 1250, gain: 0.25, vol });
        this.tone(t + 0.03, 0.08, { type: 'sine', freq: 2400, gain: 0.12, vol }); break;
      case 'death':
        this.tone(t, 0.45, { type: 'sawtooth', freq: 520, freqEnd: 45, gain: 0.25, vol, lp: 1400 });
        this.noise(t, 0.35, { filter: 'bandpass', freq: 900, freqEnd: 120, q: 0.7, gain: 0.35, vol }); break;
      case 'hurt':
        this.tone(t, 0.22, { type: 'square', freq: 170, freqEnd: 70, gain: 0.3, vol, lp: 900 });
        this.noise(t, 0.15, { filter: 'lowpass', freq: 900, gain: 0.3, vol }); break;
      case 'pickup':
        this.tone(t, 0.08, { type: 'sine', freq: 660, gain: 0.22, vol });
        this.tone(t + 0.07, 0.1, { type: 'sine', freq: 990, gain: 0.22, vol });
        this.tone(t + 0.14, 0.14, { type: 'sine', freq: 1320, gain: 0.2, vol }); break;
      case 'wave':
        this.tone(t, 0.6, { type: 'sine', freq: 60, freqEnd: 40, gain: 0.5, vol });
        [330, 440, 660].forEach((f, i) => this.tone(t + i * 0.12, 0.35, { type: 'sawtooth', freq: f, gain: 0.14, vol, lp: 2200 })); break;
      case 'clear':
        [523, 659, 784, 1046].forEach((f, i) => this.tone(t + i * 0.09, 0.22, { type: 'triangle', freq: f, gain: 0.2, vol })); break;
      case 'boss':
        this.tone(t, 1.4, { type: 'sawtooth', freq: 70, freqEnd: 45, gain: 0.45, vol, lp: 500 });
        this.tone(t, 1.4, { type: 'sawtooth', freq: 73, freqEnd: 47, gain: 0.35, vol, lp: 500 });
        this.noise(t, 1.0, { filter: 'lowpass', freq: 600, freqEnd: 80, gain: 0.4, vol }); break;
      case 'enemyShot': this.tone(t, 0.22, { type: 'sine', freq: 950, freqEnd: 220, gain: 0.2, vol }); break;
      case 'melee':
        this.noise(t, 0.12, { filter: 'bandpass', freq: 600, q: 1.2, gain: 0.45, vol });
        this.tone(t, 0.12, { type: 'sine', freq: 130, freqEnd: 60, gain: 0.35, vol }); break;
      case 'explosion':
        this.noise(t, 0.9, { filter: 'lowpass', freq: 2200, freqEnd: 60, gain: 1.0, vol, attack: 0.005 });
        this.tone(t, 0.7, { type: 'sine', freq: 80, freqEnd: 24, gain: 0.85, vol }); break;
      case 'throw': this.noise(t, 0.18, { filter: 'bandpass', freq: 400, freqEnd: 1400, q: 2, gain: 0.22, vol }); break;
      case 'allyShot':
        this.noise(t, 0.08, { filter: 'bandpass', freq: 2000, q: 0.9, gain: 0.4, vol });
        this.tone(t, 0.07, { type: 'square', freq: 260, freqEnd: 90, gain: 0.1, vol, lp: 1500 }); break;
      case 'slash':
        this.noise(t, 0.16, { filter: 'bandpass', freq: 700, freqEnd: 4000, q: 1.4, gain: 0.35, vol });
        this.tone(t, 0.12, { type: 'sine', freq: 950, freqEnd: 380, gain: 0.1, vol }); break;
      case 'roll':
        this.noise(t, 0.35, { filter: 'lowpass', freq: 900, freqEnd: 200, gain: 0.35, vol });
        this.tone(t + 0.3, 0.14, { type: 'sine', freq: 95, freqEnd: 45, gain: 0.35, vol }); break;
      case 'spawn': this.tone(t, 0.3, { type: 'sine', freq: 180, freqEnd: 900, gain: 0.08, vol }); break;
      case 'gameover':
        [440, 330, 247, 165].forEach((f, i) => this.tone(t + i * 0.2, 0.4, { type: 'sawtooth', freq: f, gain: 0.18, vol, lp: 1200 })); break;
      default: break;
    }
  }
}
