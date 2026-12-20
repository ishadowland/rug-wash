import { describe, it, expect } from 'vitest';
import { AudioEngine, VOICES } from '../src/audio/audio.js';

/* ── 假 WebAudio：只记录节点图与参数目标值，供 node 环境断言 ── */

class FakeParam {
  constructor(v = 0) {
    this.value = v;
    this.target = v;
    this.tau = 0;
    this.history = [];
  }
  setValueAtTime(v, t) {
    this.value = v;
    this.target = v;
    this.history.push(['set', v, t]);
  }
  setTargetAtTime(v, t, tau) {
    this.value = v;
    this.target = v;
    this.tau = tau;
    this.history.push(['target', v, t, tau]);
  }
  linearRampToValueAtTime(v) {
    this.value = v;
    this.target = v;
  }
  exponentialRampToValueAtTime(v) {
    this.value = v;
    this.target = v;
  }
}

class FakeNode {
  constructor(ctx, kind) {
    this.ctx = ctx;
    this.kind = kind;
    this.outs = [];
  }
  connect(dest) {
    this.outs.push(dest);
    return dest;
  }
}

class FakeGain extends FakeNode {
  constructor(ctx) {
    super(ctx, 'gain');
    this.gain = new FakeParam(1);
  }
}

class FakeFilter extends FakeNode {
  constructor(ctx) {
    super(ctx, 'filter');
    this.type = 'lowpass';
    this.frequency = new FakeParam(350);
    this.Q = new FakeParam(1);
  }
}

class FakeOsc extends FakeNode {
  constructor(ctx) {
    super(ctx, 'osc');
    this.type = 'sine';
    this.frequency = new FakeParam(440);
    this.started = null;
    this.stopped = null;
  }
  start(...a) {
    this.started = a.length ? a : true;
  }
  stop(...a) {
    this.stopped = a.length ? a : true;
  }
}

class FakeBufferSource extends FakeNode {
  constructor(ctx) {
    super(ctx, 'bufsrc');
    this.buffer = null;
    this.loop = false;
    this.started = null;
  }
  start(...a) {
    this.started = a;
  }
}

class FakeBuffer {
  constructor(channels, length, sampleRate) {
    this.numberOfChannels = channels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.duration = length / sampleRate;
    this.data = new Float32Array(length);
  }
  getChannelData() {
    return this.data;
  }
}

class FakeAudioContext {
  constructor() {
    this.sampleRate = 48000;
    this.currentTime = 2.5;
    this.state = 'running';
    this.destination = new FakeNode(this, 'destination');
    this.gains = [];
    this.filters = [];
    this.oscillators = [];
    this.bufferSources = [];
  }
  createGain() {
    const n = new FakeGain(this);
    this.gains.push(n);
    return n;
  }
  createBiquadFilter() {
    const n = new FakeFilter(this);
    this.filters.push(n);
    return n;
  }
  createOscillator() {
    const n = new FakeOsc(this);
    this.oscillators.push(n);
    return n;
  }
  createBufferSource() {
    const n = new FakeBufferSource(this);
    this.bufferSources.push(n);
    return n;
  }
  createBuffer(channels, length, sampleRate) {
    return new FakeBuffer(channels, length, sampleRate);
  }
  resume() {
    this.state = 'running';
  }
}

function setup() {
  const engine = new AudioEngine({ audioContextCtor: FakeAudioContext });
  const ctx = engine.ensure();
  return { engine, ctx };
}

const noiseTargets = (engine, id) => engine.voices[id].noise.map((l) => l.gainNode.gain.target);
const oscTargets = (engine, id) => engine.voices[id].osc.map((l) => l.gainNode.gain.target);
const oscFreqs = (engine, id) => engine.voices[id].osc.map((l) => l.osc.frequency.target);

describe('audio 拟真音效（issue #5）', () => {
  it('没有 WebAudio 时 ensure() 返回 null，其余方法安静降级', () => {
    const engine = new AudioEngine();
    expect(engine.ensure()).toBeNull();
    expect(() => engine.update('vacuum', true, 1)).not.toThrow();
    expect(() => engine.silence()).not.toThrow();
    expect(() => engine.setMuted(true)).not.toThrow();
    expect(() => engine.click()).not.toThrow();
  });

  it('ensure() 建好每件工具的独立音轨 + 环境底噪，且重复调用复用同一上下文', () => {
    const { engine, ctx } = setup();
    expect(engine.ready).toBe(true);
    // 基础 5 件工具必须齐全；工具总数按关卡扩展（如 issue #2 的高压洗车机），
    // 因此音轨集合按 VOICES 的键动态断言，而不是写死件数
    for (const id of ['brush', 'dryer', 'extract', 'spray', 'vacuum']) {
      expect(Object.keys(engine.voices)).toContain(id);
    }
    expect(Object.keys(engine.voices).sort()).toEqual(Object.keys(VOICES).sort());
    for (const id of Object.keys(VOICES)) {
      expect(engine.voices[id].noise.length).toBe(VOICES[id].noise.length);
      expect(engine.voices[id].osc.length).toBe(VOICES[id].osc.length);
    }
    expect(engine.noiseBuf.duration).toBeCloseTo(2, 5);
    expect(engine.noiseBuf.getChannelData(0).some((v) => v !== 0)).toBe(true);
    expect(engine.ambSrc.loop).toBe(true);
    expect(engine.ambGain.gain.value).toBeCloseTo(0.05, 6);
    expect(ctx.gains.length).toBeGreaterThan(10);
    expect(engine.ensure()).toBe(ctx);
  });

  it('每件工具都有多层叠加，不再是单一白噪（真空 ≥2 噪声 + ≥2 振荡器）', () => {
    for (const id of Object.keys(VOICES)) {
      const n = VOICES[id].noise.length;
      const o = VOICES[id].osc.length;
      expect(n + o).toBeGreaterThanOrEqual(3);
    }
    expect(VOICES.vacuum.noise.length).toBeGreaterThanOrEqual(2);
    expect(VOICES.vacuum.osc.map((o) => o.type)).toContain('sawtooth');
    // 戴森类：电机主音在高频段（不是原来的 58Hz 低嗡）
    const main = VOICES.vacuum.osc[0];
    expect(main.freq).toBeGreaterThan(500);
    expect(main.filter.freq).toBeGreaterThan(600);
    // 喷壶是高频雾化嘶声 + 脉冲调制
    expect(VOICES.spray.noise[0].filter.freq).toBeGreaterThan(3500);
    expect(VOICES.spray.noise[0].tremolo.rate).toBeGreaterThan(2);
  });

  it('按下 vacuum：各层增益 > 0、电机升频；松开：增益归 0、频率回落到怠速', () => {
    const { engine } = setup();
    engine.update('vacuum', true, 1);
    expect(noiseTargets(engine, 'vacuum').every((g) => g > 0)).toBe(true);
    expect(oscTargets(engine, 'vacuum').every((g) => g > 0)).toBe(true);
    const playing = oscFreqs(engine, 'vacuum')[0];
    expect(playing).toBeGreaterThan(600);
    expect(playing).toBeLessThan(760);

    engine.update('vacuum', false, 0);
    expect(noiseTargets(engine, 'vacuum').every((g) => g === 0)).toBe(true);
    expect(oscTargets(engine, 'vacuum').every((g) => g === 0)).toBe(true);
    expect(oscFreqs(engine, 'vacuum')[0]).toBeLessThan(400);
  });

  it('intensity 影响音量与转速：强度低时更轻更慢', () => {
    const a = setup();
    a.engine.update('vacuum', true, 1);
    const loud = a.engine.voices.vacuum.noise[0].gainNode.gain.target;
    const fast = a.engine.voices.vacuum.osc[0].osc.frequency.target;

    const b = setup();
    b.engine.update('vacuum', true, 0.2);
    const soft = b.engine.voices.vacuum.noise[0].gainNode.gain.target;
    const slow = b.engine.voices.vacuum.osc[0].osc.frequency.target;

    expect(soft).toBeLessThan(loud);
    expect(slow).toBeLessThan(fast);
    expect(soft).toBeGreaterThan(0);
  });

  it('按下瞬间有起音瞬态（新增振荡器），持续按下不重复触发', () => {
    const { engine, ctx } = setup();
    const before = ctx.oscillators.length;
    engine.update('vacuum', true, 1);
    expect(ctx.oscillators.length).toBe(before + 1);
    engine.update('vacuum', true, 1);
    engine.update('vacuum', true, 0.8);
    expect(ctx.oscillators.length).toBe(before + 1);
    // 松开再按 → 再次触发
    engine.update('vacuum', false, 0);
    engine.update('vacuum', true, 1);
    expect(ctx.oscillators.length).toBe(before + 2);
  });

  it('切换工具时上一件工具的独立音轨被收掉', () => {
    const { engine } = setup();
    engine.update('vacuum', true, 1);
    expect(noiseTargets(engine, 'vacuum').every((g) => g > 0)).toBe(true);

    engine.update('spray', true, 1);
    expect(noiseTargets(engine, 'vacuum').every((g) => g === 0)).toBe(true);
    expect(oscTargets(engine, 'vacuum').every((g) => g === 0)).toBe(true);
    const spray = noiseTargets(engine, 'spray');
    expect(spray.length).toBe(3);
    // 喷壶带 6.4Hz 脉冲调制，某一时刻增益在 0 与峰值之间
    expect(spray.every((g) => g >= 0 && g < 0.5)).toBe(true);
    expect(spray[0]).toBeGreaterThan(0);
  });

  it('5 件工具按下都有声音；刷子有随机抖动，抽洗机有咕噜频率漂移', () => {
    for (const id of Object.keys(VOICES)) {
      const { engine } = setup();
      engine.update(id, true, 1);
      const all = [...noiseTargets(engine, id), ...oscTargets(engine, id)];
      expect(all.length).toBeGreaterThan(0);
      expect(all.every((g) => Number.isFinite(g) && g >= 0)).toBe(true);
      expect(all.some((g) => g > 0)).toBe(true);
    }

    const { engine } = setup();
    engine.update('brush', true, 1);
    const first = engine.voices.brush.noise[0].gainNode.gain.target;
    let varied = false;
    for (let i = 0; i < 20 && !varied; i++) {
      engine.update('brush', true, 1);
      if (engine.voices.brush.noise[0].gainNode.gain.target !== first) varied = true;
    }
    expect(varied).toBe(true);

    const e2 = setup();
    e2.engine.update('extract', true, 1);
    const f1 = oscFreqs(e2.engine, 'extract')[0];
    e2.ctx.currentTime += 0.35;
    e2.engine.update('extract', true, 1);
    const f2 = oscFreqs(e2.engine, 'extract')[0];
    expect(f1).toBeGreaterThan(60);
    expect(f1).toBeLessThan(130);
    expect(f2).not.toBe(f1);
  });

  it('silence() 把全部工具音轨归零，静音开关控制总音量', () => {
    const { engine, ctx } = setup();
    engine.update('dryer', true, 1);
    engine.silence();
    for (const id of Object.keys(VOICES)) {
      expect([...noiseTargets(engine, id), ...oscTargets(engine, id)].every((g) => g === 0)).toBe(true);
    }
    expect(engine._prevOn).toBe(false);

    engine.setMuted(true);
    expect(engine.master.gain.target).toBe(0);
    engine.setMuted(false);
    expect(engine.master.gain.target).toBeCloseTo(0.5, 6);
    expect(ctx.master ?? engine.master).toBeTruthy();
  });

  it('未知工具 / 非数值强度不抛错、不产生 NaN', () => {
    const { engine } = setup();
    expect(() => engine.update('nope', true, 1)).not.toThrow();
    expect(() => engine.update('vacuum', true, NaN)).not.toThrow();
    const all = [...noiseTargets(engine, 'vacuum'), ...oscTargets(engine, 'vacuum')];
    expect(all.every((g) => Number.isFinite(g))).toBe(true);
    expect(oscFreqs(engine, 'vacuum').every((f) => Number.isFinite(f) && f > 0)).toBe(true);
  });

  it('click / plop / chime 仍能发声且节点接在 master 上', () => {
    const { engine, ctx } = setup();
    const before = ctx.oscillators.length;
    engine.click();
    expect(ctx.oscillators.length).toBe(before + 1);
    engine.plop();
    expect(ctx.oscillators.length).toBe(before + 2);
    engine.chime();
    expect(ctx.oscillators.length).toBe(before + 6);
    for (const o of ctx.oscillators.slice(before)) {
      expect(o.started).not.toBeNull();
      expect(o.stopped).not.toBeNull();
      expect(o.outs.length).toBe(1);
    }
  });
});
