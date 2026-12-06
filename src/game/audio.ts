/**
 * Procedural Web Audio Engine (Zero External Audio Files)
 * Synthesizes rain & distant city hum, pistol gunshot with reverb tail,
 * metallic reload click, laser lock-on warning tone, radio chirp on HOLD/MOVE,
 * body-block vest thud, and flatline/extraction stings.
 */

class ProceduralAudioEngine {
  private ctx: AudioContext | null = null;
  private isMuted = false;
  private ambientGain: GainNode | null = null;
  private rainSource: AudioBufferSourceNode | null = null;
  private cityHumOsc: OscillatorNode | null = null;
  private reverbBuffer: AudioBuffer | null = null;
  private ambientRunning = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.reverbBuffer = this.createImpulseResponse(1.4, 2.8);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private createImpulseResponse(duration: number, decay: number): AudioBuffer | null {
    if (!this.ctx) return null;
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * duration);
    const impulse = this.ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
      }
    }
    return impulse;
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    if (this.ambientGain && this.ctx) {
      this.ambientGain.gain.setTargetAtTime(muted ? 0 : 0.18, this.ctx.currentTime, 0.08);
    }
  }

  public getMuted(): boolean {
    return this.isMuted;
  }

  public startAmbientRainAndCityHum(): void {
    const ctx = this.ensureContext();
    if (!ctx || this.ambientRunning) return;

    try {
      const masterGain = ctx.createGain();
      masterGain.gain.value = this.isMuted ? 0 : 0.18;
      masterGain.connect(ctx.destination);
      this.ambientGain = masterGain;

      // 4-second looping pink-ish rain noise buffer
      const bufferSize = ctx.sampleRate * 4;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.96300 * b1 + white * 0.2965164;
        b2 = 0.57000 * b2 + white * 1.0526913;
        output[i] = (b0 + b1 + b2 + white * 0.1848) * 0.05;
      }

      const rainNode = ctx.createBufferSource();
      rainNode.buffer = noiseBuffer;
      rainNode.loop = true;

      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 1350;
      bandpass.Q.value = 0.7;

      rainNode.connect(bandpass);
      bandpass.connect(masterGain);
      rainNode.start();
      this.rainSource = rainNode;

      // Distant midnight city hum (58 Hz sub drone)
      const humOsc = ctx.createOscillator();
      humOsc.type = 'sawtooth';
      humOsc.frequency.value = 58;

      const humFilter = ctx.createBiquadFilter();
      humFilter.type = 'lowpass';
      humFilter.frequency.value = 110;

      const humGain = ctx.createGain();
      humGain.gain.value = 0.22;

      humOsc.connect(humFilter);
      humFilter.connect(humGain);
      humGain.connect(masterGain);
      humOsc.start();
      this.cityHumOsc = humOsc;

      this.ambientRunning = true;
    } catch {
      // Ignore autoplay restrictions until user gesture
    }
  }

  public stopAmbient(): void {
    try {
      this.rainSource?.stop();
      this.rainSource?.disconnect();
    } catch {}
    try {
      this.cityHumOsc?.stop();
      this.cityHumOsc?.disconnect();
    } catch {}
    this.rainSource = null;
    this.cityHumOsc = null;
    this.ambientGain = null;
    this.ambientRunning = false;
  }

  public playPistolShot(isEnemy = false): void {
    if (this.isMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const pitchJitter = 1 + (Math.random() * 0.14 - 0.07);

    // 1. Punchy low-mid body transient
    const bodyOsc = ctx.createOscillator();
    bodyOsc.type = 'triangle';
    bodyOsc.frequency.setValueAtTime((isEnemy ? 160 : 210) * pitchJitter, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(38, now + 0.11);

    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(isEnemy ? 0.28 : 0.45, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    bodyOsc.connect(bodyGain);
    bodyGain.connect(ctx.destination);
    bodyOsc.start(now);
    bodyOsc.stop(now + 0.13);

    // 2. Crisp gunshot crack + alley reverb tail
    const crackDur = 0.26;
    const crackBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * crackDur), ctx.sampleRate);
    const data = crackBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const env = Math.pow(1 - i / data.length, 1.9);
      data[i] = (Math.random() * 2 - 1) * env;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = crackBuf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime((isEnemy ? 1400 : 2100) * pitchJitter, now);
    filter.Q.value = 0.85;

    const dryGain = ctx.createGain();
    dryGain.gain.setValueAtTime(isEnemy ? 0.26 : 0.42, now);
    dryGain.gain.exponentialRampToValueAtTime(0.001, now + crackDur);

    noise.connect(filter);
    filter.connect(dryGain);
    dryGain.connect(ctx.destination);

    // Alley reverb tail
    if (this.reverbBuffer) {
      const convolver = ctx.createConvolver();
      convolver.buffer = this.reverbBuffer;
      const wetGain = ctx.createGain();
      wetGain.gain.setValueAtTime(isEnemy ? 0.18 : 0.24, now);
      wetGain.gain.exponentialRampToValueAtTime(0.001, now + 1.1);
      filter.connect(convolver);
      convolver.connect(wetGain);
      wetGain.connect(ctx.destination);
    }

    noise.start(now);
  }

  public playReloadClick(): void {
    if (this.isMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Magazine eject click at t=0, slide rack metallic lock at t=0.85s
    const playMetallicClick = (time: number, freq1: number, freq2: number) => {
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq1, time);
      osc.frequency.setValueAtTime(freq2, time + 0.035);

      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = freq2;
      bandpass.Q.value = 4.5;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.2, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.09);

      osc.connect(bandpass);
      bandpass.connect(gain);
      gain.connect(ctx.destination);
      osc.start(time);
      osc.stop(time + 0.1);
    };

    playMetallicClick(now, 1100, 1650);
    playMetallicClick(now + 0.45, 920, 1420);
    playMetallicClick(now + 0.95, 1450, 2200);
  }

  public playLaserLockWarning(urgency = 0.5): void {
    if (this.isMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const baseFreq = 1950 + urgency * 650;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.linearRampToValueAtTime(baseFreq + 220, now + 0.09);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playRadioChirp(command: 'MOVE' | 'HOLD'): void {
    if (this.isMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Radio squelch burst + two-tone vocal-formant filtered chirp
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    if (command === 'MOVE') {
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.setValueAtTime(780, now + 0.065);
    } else {
      osc.frequency.setValueAtTime(740, now);
      osc.frequency.setValueAtTime(440, now + 0.065);
    }

    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.value = command === 'MOVE' ? 1250 : 950;
    formant.Q.value = 3.0;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(formant);
    formant.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playVestImpact(): void {
    if (this.isMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Heavy Kevlar punch + ceramic armor plate ring
    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(135, now);
    thud.frequency.exponentialRampToValueAtTime(32, now + 0.22);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.55, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    thud.connect(gain);
    gain.connect(ctx.destination);
    thud.start(now);
    thud.stop(now + 0.25);
  }

  public playEnemyNeutralized(): void {
    if (this.isMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.14);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public playCivilianPenaltyWarning(): void {
    if (this.isMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.setValueAtTime(185, now + 0.14);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.35);
  }

  public playFlatlineDefeatSting(): void {
    if (this.isMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Stark ECG flatline tone + sub drop
    const flatline = ctx.createOscillator();
    flatline.type = 'sine';
    flatline.frequency.setValueAtTime(980, now);

    const flatGain = ctx.createGain();
    flatGain.gain.setValueAtTime(0.22, now);
    flatGain.gain.setValueAtTime(0.22, now + 0.65);
    flatGain.gain.exponentialRampToValueAtTime(0.001, now + 1.35);

    flatline.connect(flatGain);
    flatGain.connect(ctx.destination);
    flatline.start(now);
    flatline.stop(now + 1.38);
  }

  public playExtractionVictorySting(): void {
    if (this.isMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Warm extraction-complete synth pad chord + crystalline chime arpeggio (A major 9th noir resolution)
    const padNotes = [220, 277.18, 329.63, 415.3, 493.88];
    padNotes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx < 3 ? 'triangle' : 'sine';
      const startT = now + idx * 0.085;
      osc.frequency.setValueAtTime(freq, startT);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1600, startT);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, startT);
      gain.gain.linearRampToValueAtTime(idx < 3 ? 0.13 : 0.09, startT + 0.16);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 2.45);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      if (this.reverbBuffer) {
        const conv = ctx.createConvolver();
        conv.buffer = this.reverbBuffer;
        const wet = ctx.createGain();
        wet.gain.setValueAtTime(0.07, startT);
        wet.gain.exponentialRampToValueAtTime(0.001, now + 2.55);
        filter.connect(conv);
        conv.connect(wet);
        wet.connect(ctx.destination);
      }

      osc.start(startT);
      osc.stop(now + 2.5);
    });

    // 2. Heavy armored SUV door latch/slam at t = 1.85s as the VIP steps inside
    const slamTime = now + 1.85;
    const slamOsc = ctx.createOscillator();
    slamOsc.type = 'triangle';
    slamOsc.frequency.setValueAtTime(115, slamTime);
    slamOsc.frequency.exponentialRampToValueAtTime(28, slamTime + 0.22);

    const slamGain = ctx.createGain();
    slamGain.gain.setValueAtTime(0.45, slamTime);
    slamGain.gain.exponentialRampToValueAtTime(0.001, slamTime + 0.25);
    slamOsc.connect(slamGain);
    slamGain.connect(ctx.destination);
    slamOsc.start(slamTime);
    slamOsc.stop(slamTime + 0.26);
  }
}

export const soundEngine = new ProceduralAudioEngine();
