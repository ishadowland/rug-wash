/**
 * WebAudio 程序化音效（无任何音频文件，issue #5 拟真重做）。
 *
 * 每件工具不再是一条「白噪 + 滤波器」，而是多层声音叠加：
 *  - noise 层：气流 / 摩擦 / 水声（白噪 → 高通 → 带通/低通 → 增益，可带振幅调制 tremolo）
 *  - osc  层：电机 / 涡轮 / 泵机（振荡器 → 滤波 → 增益，按下时升频、带抖动 vibrato / 咕噜 gurgle）
 *  - startClick：按下瞬间的开关 / 扳机 / 电机启动瞬态
 * 所有增益与频率都由 update() 用 setTargetAtTime 平滑，效果接近真实设备。
 *
 * 只有在用户手势后才能创建 AudioContext（浏览器自动播放策略）。
 */

/** 各工具的声音配方（纯数据，可被单测直接断言） */
export const VOICES = {
  // 戴森类无刷数字电机吸尘器：高频涡轮哨音 + 宽带气流嘶声 + 低频机身共鸣
  vacuum: {
    label: '无刷吸尘器',
    noise: [
      // 高速气流嘶声（主质感）
      { gain: 0.36, hp: 650, filter: { type: 'bandpass', freq: 2500, q: 0.55 } },
      // 机身低频共鸣
      { gain: 0.22, filter: { type: 'lowpass', freq: 185, q: 0.8 } },
    ],
    osc: [
      // 数字电机主音：720Hz 锯齿 → 带通塑形（涡轮哨音）
      { type: 'sawtooth', freq: 720, gain: 0.085, filter: { type: 'bandpass', freq: 1150, q: 2.4 } },
      // 二次谐波哨音
      { type: 'sine', freq: 2160, gain: 0.022, filter: { type: 'highpass', freq: 1500, q: 0.7 } },
    ],
    pitchIdle: 0.42,
    pitchLoad: 0.2,
    attack: 0.06,
    release: 0.1,
    vibrato: { rate: 6.1, depth: 0.011 },
    startClick: { type: 'square', freq: 1500, dur: 0.018, gain: 0.045 },
  },

  // 触发式喷壶：高压雾化嘶声（一下一下的「噗嗤」）+ 瓶内液体晃动
  spray: {
    label: '触发式喷壶',
    noise: [
      { gain: 0.42, hp: 2800, filter: { type: 'bandpass', freq: 5200, q: 1.1 }, tremolo: { rate: 6.4, depth: 0.72 } },
      // 泵芯机械声（中频）
      { gain: 0.08, filter: { type: 'bandpass', freq: 1350, q: 2.4 }, tremolo: { rate: 6.4, depth: 0.6 } },
      { gain: 0.09, filter: { type: 'bandpass', freq: 420, q: 2.2 }, tremolo: { rate: 3.1, depth: 0.5 } },
    ],
    osc: [],
    pitchIdle: 0.6,
    attack: 0.02,
    release: 0.06,
    strokeJitter: 0.12,
    startClick: { type: 'square', freq: 2100, dur: 0.014, gain: 0.05 },
  },

  // 硬毛刷：刷毛摩擦（中频）+ 尖端高频沙沙 + 毯面低频推挤，随拖动速度抖动
  brush: {
    label: '硬毛刷',
    noise: [
      { gain: 0.34, filter: { type: 'bandpass', freq: 1250, q: 0.75 } },
      { gain: 0.2, hp: 2200, filter: { type: 'bandpass', freq: 3400, q: 0.9 } },
      { gain: 0.14, filter: { type: 'lowpass', freq: 260, q: 0.7 } },
    ],
    osc: [],
    pitchIdle: 0.5,
    attack: 0.025,
    release: 0.06,
    strokeJitter: 0.55,
  },

  // 抽洗机：泵机低鸣 + 吸口气流 + 污水咕噜 + 泡沫破裂细碎声
  extract: {
    label: '抽洗机',
    noise: [
      { gain: 0.34, filter: { type: 'lowpass', freq: 380, q: 0.7 } },
      { gain: 0.3, filter: { type: 'bandpass', freq: 310, q: 3.2 }, tremolo: { rate: 8.7, depth: 0.6 } },
      { gain: 0.12, hp: 1200, filter: { type: 'bandpass', freq: 2000, q: 0.9 }, strokeJitter: 0.8 },
    ],
    osc: [
      { type: 'triangle', freq: 92, gain: 0.11, filter: { type: 'lowpass', freq: 420, q: 0.7 } },
      { type: 'sine', freq: 184, gain: 0.035, filter: { type: 'lowpass', freq: 520, q: 0.7 } },
    ],
    pitchIdle: 0.55,
    pitchLoad: 0.12,
    attack: 0.07,
    release: 0.11,
    vibrato: { rate: 5.2, depth: 0.018 },
    gurgle: { rate: 3.4, depth: 0.06 },
  },

  // 吹梳机：宽频主气流 + 出风口高频哨声 + 小型涡轮电机 + 扇叶颤振
  dryer: {
    label: '吹梳机',
    noise: [
      { gain: 0.38, filter: { type: 'bandpass', freq: 1150, q: 0.42 }, tremolo: { rate: 13.5, depth: 0.16 } },
      { gain: 0.16, hp: 3000, filter: { type: 'bandpass', freq: 4200, q: 0.8 } },
      { gain: 0.1, filter: { type: 'lowpass', freq: 240, q: 0.7 } },
    ],
    osc: [{ type: 'triangle', freq: 330, gain: 0.05, filter: { type: 'lowpass', freq: 900, q: 0.8 } }],
    pitchIdle: 0.45,
    pitchLoad: 0.16,
    attack: 0.05,
    release: 0.09,
    vibrato: { rate: 8.5, depth: 0.008 },
  },

  // 高压洗车机（issue #2）：高压水柱嘶声 + 泵机低频轰鸣 + 扳机起动瞬态
  washer: {
    label: '高压洗车机',
    noise: [
      // 高压水柱：高频宽嘶（比喷雾更亮更薄）
      { gain: 0.4, hp: 1400, filter: { type: 'highpass', freq: 2400, q: 0.5 } },
      // 泵体与水管共鸣
      { gain: 0.2, filter: { type: 'lowpass', freq: 190, q: 0.8 } },
      // 喷嘴压力脉动：柱塞泵的顿挫感（中频轻微颤动）
      { gain: 0.09, filter: { type: 'bandpass', freq: 900, q: 2 }, tremolo: { rate: 5.4, depth: 0.35 } },
    ],
    osc: [
      // 柱塞泵电机：低频锯齿
      { type: 'sawtooth', freq: 44, gain: 0.07, filter: { type: 'lowpass', freq: 190, q: 0.9 } },
    ],
    pitchIdle: 0.4,
    pitchLoad: 0.12,
    attack: 0.04,
    release: 0.08,
    vibrato: { rate: 9.2, depth: 0.01 },
    startClick: { type: 'square', freq: 900, dur: 0.02, gain: 0.05 },
  },
};

const MASTER_GAIN = 0.5;

export class AudioEngine {
  /**
   * @param {{ audioContextCtor?: any }} [opts] 测试时可注入假的 AudioContext
   */
  constructor(opts = {}) {
    this.ctx = null;
    this.muted = false;
    this.tool = null;
    this.ready = false;
    this.voices = {};
    this._AudioContextCtor = opts.audioContextCtor || null;
    this._prevOn = false;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume?.();
      return this.ctx;
    }
    const AC =
      this._AudioContextCtor ||
      (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext));
    if (!AC) return null;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : MASTER_GAIN;
    this.master.connect(ctx.destination);

    // 2 秒白噪缓冲，所有噪声层共用（按随机偏移起播，让各层不相关）
    const len = Math.floor(ctx.sampleRate * 2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    // 环境底噪（很轻的「房间里」声音）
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
    this.ambSrc.start(0, 1.3);

    // 每件工具的音色都预先建好，切换工具只是把别的音轨增益收到 0
    for (const [id, def] of Object.entries(VOICES)) {
      this.voices[id] = this._buildVoice(ctx, def, buf);
    }

    this.ready = true;
    return ctx;
  }

  _buildVoice(ctx, def, noiseBuf) {
    const voice = { def, noise: [], osc: [] };
    const bufDur = noiseBuf.duration || 2;

    for (const layer of def.noise) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      let node = src;
      if (layer.hp) {
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = layer.hp;
        hp.Q.value = 0.5;
        node.connect(hp);
        node = hp;
      }
      const filter = ctx.createBiquadFilter();
      filter.type = layer.filter.type;
      filter.frequency.value = layer.filter.freq;
      filter.Q.value = layer.filter.q ?? 0.7;
      const gainNode = ctx.createGain();
      gainNode.gain.value = 0;
      node.connect(filter);
      filter.connect(gainNode);
      gainNode.connect(this.master);
      src.start(0, Math.random() * bufDur * 0.95);
      voice.noise.push({ def: layer, src, filter, gainNode });
    }

    for (const layer of def.osc) {
      const osc = ctx.createOscillator();
      osc.type = layer.type;
      osc.frequency.value = layer.freq;
      let tail = osc;
      let filter = null;
      if (layer.filter) {
        filter = ctx.createBiquadFilter();
        filter.type = layer.filter.type;
        filter.frequency.value = layer.filter.freq;
        filter.Q.value = layer.filter.q ?? 0.7;
        osc.connect(filter);
        tail = filter;
      }
      const gainNode = ctx.createGain();
      gainNode.gain.value = 0;
      tail.connect(gainNode);
      gainNode.connect(this.master);
      osc.start();
      voice.osc.push({ def: layer, osc, filter, gainNode });
    }

    return voice;
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : MASTER_GAIN, this.ctx.currentTime, 0.04);
    }
  }

  /** 每帧（或 ~20Hz）调用：active=是否按住工具，intensity 0..1 */
  update(toolId, active, intensity = 1) {
    if (!this.ready) return;
    const voice = this.voices[toolId];
    if (!voice) return;
    const def = voice.def;
    const t = this.ctx.currentTime;
    const inten = Number.isFinite(intensity) ? Math.max(0, Math.min(1, intensity)) : 1;
    const on = active ? 1 : 0;

    // 切换工具时把上一件工具的音轨收掉（每件工具是独立音轨）
    if (this.tool !== toolId) {
      const prev = this.voices[this.tool];
      if (prev) this._muteVoice(prev, t);
      this.tool = toolId;
    }

    // 起音瞬态：按下瞬间的开关 / 扳机 / 电机启动声
    if (on && !this._prevOn && def.startClick) {
      const c = def.startClick;
      this._tone(c.type, c.freq, t, c.dur, c.gain);
    }
    this._prevOn = !!on;

    const tau = on ? def.attack ?? 0.07 : def.release ?? 0.09;

    for (const layer of voice.noise) {
      let g = layer.def.gain * on * (0.35 + 0.65 * inten);
      const jitter = layer.def.strokeJitter ?? def.strokeJitter ?? 0;
      if (on && jitter) g *= 1 - jitter * Math.random();
      const trem = layer.def.tremolo;
      if (trem) {
        const m = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * trem.rate);
        g *= 1 - trem.depth + trem.depth * m;
      }
      layer.gainNode.gain.setTargetAtTime(g, t, tau);
    }

    const idle = def.pitchIdle ?? 0.6;
    const load = def.pitchLoad ?? 0.15;
    for (const layer of voice.osc) {
      let g = layer.def.gain * on * (0.35 + 0.65 * inten);
      const jitter = layer.def.strokeJitter ?? def.strokeJitter ?? 0;
      if (on && jitter) g *= 1 - jitter * Math.random();
      layer.gainNode.gain.setTargetAtTime(g, t, tau);

      // 按下时升频（电机带负载转速上升），松开时回落到怠速再淡出
      let f = layer.def.freq * (idle + (1 - idle) * on * (1 - load + load * inten));
      if (def.vibrato) f *= 1 + def.vibrato.depth * Math.sin(t * Math.PI * 2 * def.vibrato.rate);
      if (def.gurgle && on) {
        f *= 1 + def.gurgle.depth * Math.sin(t * Math.PI * 2 * def.gurgle.rate + Math.sin(t * 1.7) * 1.3);
      }
      layer.osc.frequency.setTargetAtTime(f, t, def.freqTau ?? 0.05);
    }
  }

  _muteVoice(voice, t, tau = 0.05) {
    for (const layer of voice.noise) layer.gainNode.gain.setTargetAtTime(0, t, tau);
    for (const layer of voice.osc) layer.gainNode.gain.setTargetAtTime(0, t, tau);
  }

  /** 停止所有工具声（暂停 / 结算 / 切屏），环境底噪保留 */
  silence() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    for (const voice of Object.values(this.voices)) this._muteVoice(voice, t);
    this._prevOn = false;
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
