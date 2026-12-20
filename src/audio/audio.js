/**
 * WebAudio 程序化音效（无任何音频文件）。
 * 5 件工具：噪声滤波 + 振荡器；另有环境底噪与提示音。
 * 只有在用户手势后才能创建 AudioContext（浏览器自动播放策略）。
 */
const CFG = {
  vacuum: { filter: { type: 'bandpass', freq: 760, q: 0.8 }, noiseGain: 0.42, osc: { type: 'sawtooth', freq: 58, lp: 200 }, oscGain: 0.17 },
  spray: { filter: { type: 'highpass', freq: 3200, q: 0.5 }, noiseGain: 0.36, osc: null, oscGain: 0 },
  brush: { filter: { type: 'bandpass', freq: 950, q: 0.7 }, noiseGain: 0.5, osc: null, oscGain: 0 },
  extract: { filter: { type: 'lowpass', freq: 300, q: 0.6 }, noiseGain: 0.5, osc: { type: 'triangle', freq: 110, lp: 450 }, oscGain: 0.18 },
  dryer: { filter: { type: 'bandpass', freq: 1500, q: 0.55 }, noiseGain: 0.4, osc: null, oscGain: 0 },
  // 高压洗车机：尖锐的水声 + 泵的低频轰鸣（issue #2）
  washer: { filter: { type: 'highpass', freq: 1900, q: 0.45 }, noiseGain: 0.44, osc: { type: 'sawtooth', freq: 44, lp: 190 }, oscGain: 0.24 },
};

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.tool = null;
    this.ready = false;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume?.();
      return this.ctx;
    }
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return null;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(ctx.destination);

    const len = Math.floor(ctx.sampleRate * 2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    // 工具音轨
    this.noiseSrc = ctx.createBufferSource();
    this.noiseSrc.buffer = buf;
    this.noiseSrc.loop = true;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'bandpass';
    this.filter.frequency.value = 800;
    this.filter.Q.value = 0.7;
    this.noiseGain = ctx.createGain();
    this.noiseGain.gain.value = 0;
    this.noiseSrc.connect(this.filter);
    this.filter.connect(this.noiseGain);
    this.noiseGain.connect(this.master);

    this.osc = ctx.createOscillator();
    this.osc.type = 'sawtooth';
    this.osc.frequency.value = 60;
    this.oscFilter = ctx.createBiquadFilter();
    this.oscFilter.type = 'lowpass';
    this.oscFilter.frequency.value = 220;
    this.oscGain = ctx.createGain();
    this.oscGain.gain.value = 0;
    this.osc.connect(this.oscFilter);
    this.oscFilter.connect(this.oscGain);
    this.oscGain.connect(this.master);

    // 环境底噪（很轻的"房间里"声音）
    this.ambSrc = ctx.createBufferSource();
    this.ambSrc.buffer = buf;
    this.ambSrc.loop = true;
    this.ambFilter = ctx.createBiquadFilter();
    this.ambFilter.type = 'lowpass';
    this.ambFilter.frequency.value = 170;
    this.ambGain = ctx.createGain();
    this.ambGain.gain.value = 0.05;
    this.ambSrc.connect(this.ambFilter);
    this.ambFilter.connect(this.ambGain);
    this.ambGain.connect(this.master);

    this.noiseSrc.start();
    this.osc.start();
    this.ambSrc.start();
    this.ready = true;
    return ctx;
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.5, this.ctx.currentTime, 0.04);
    }
  }

  /** 每帧（或 ~20Hz）调用：active=是否按住工具，intensity 0..1 */
  update(toolId, active, intensity = 1) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const cfg = CFG[toolId];
    if (this.tool !== toolId) {
      this.tool = toolId;
      if (cfg) {
        this.filter.type = cfg.filter.type;
        this.filter.frequency.setTargetAtTime(cfg.filter.freq, t, 0.04);
        this.filter.Q.setTargetAtTime(cfg.filter.q ?? 0.7, t, 0.04);
        if (cfg.osc) {
          this.osc.type = cfg.osc.type;
          this.osc.frequency.setTargetAtTime(cfg.osc.freq, t, 0.04);
          this.oscFilter.frequency.setTargetAtTime(cfg.osc.lp, t, 0.04);
        }
      }
    }
    if (!cfg) return;
    const on = active ? 1 : 0;
    const inten = Math.max(0, Math.min(1, intensity));
    let ng = on * cfg.noiseGain * (0.35 + 0.65 * inten);
    const og = cfg.osc ? on * cfg.oscGain * (0.5 + 0.5 * inten) : 0;
    if (on && (toolId === 'brush' || toolId === 'spray')) ng *= 0.72 + 0.56 * Math.random();
    this.noiseGain.gain.setTargetAtTime(ng, t, toolId === 'brush' ? 0.03 : 0.07);
    this.oscGain.gain.setTargetAtTime(og, t, 0.07);
    if (toolId === 'extract' && on) this.osc.frequency.setTargetAtTime(108 + 20 * Math.sin(t * 9.3), t, 0.05);
    if (toolId === 'vacuum' && on) this.osc.frequency.setTargetAtTime(56 + 8 * inten, t, 0.05);
  }

  /** 停止所有工具声（暂停 / 结算 / 切屏） */
  silence() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.noiseGain.gain.setTargetAtTime(0, t, 0.05);
    this.oscGain.gain.setTargetAtTime(0, t, 0.05);
  }

  _tone(type, freq, t0, dur, gain) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(this.master);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  click() {
    if (!this.ensure()) return;
    this._tone('square', 880, this.ctx.currentTime, 0.05, 0.08);
  }

  plop() {
    if (!this.ensure()) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(520, t);
    o.frequency.exponentialRampToValueAtTime(180, t + 0.12);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.2);
  }

  chime() {
    if (!this.ensure()) return;
    const t = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => this._tone('sine', f, t + i * 0.11, 0.55, 0.12));
  }
}
