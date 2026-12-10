/**
 * FF7 テーマ用のサウンド (BGM / 効果音)。
 *
 * すべて Web Audio API でその場で合成するオリジナル音源。
 * 原作の楽曲・効果音は著作物のため使用しない (曲も原作のメロディを模していない)。
 */

type Wave = OscillatorType;

/** 1 小節 = 8 分音符 8 つ。[MIDI ノート番号 | null(休符), 長さ(8 分音符いくつ分)] */
type Phrase = Array<[number | null, number]>;

/** コード: 構成音 (MIDI) と長さ (8 分音符いくつ分) */
type Chord = { notes: [number, number, number]; length: number };

const BPM = 88;
const EIGHTH = 60 / BPM / 2;
const STEPS_PER_BAR = 8;

// ── 曲データ (オリジナル。F メジャー / 16 小節ループ) ──

const F: Chord['notes'] = [53, 57, 60];
const C: Chord['notes'] = [48, 52, 55];
const Dm: Chord['notes'] = [50, 53, 57];
const Bb: Chord['notes'] = [46, 50, 53];
const Gm: Chord['notes'] = [43, 46, 50];
const Am: Chord['notes'] = [45, 48, 52];

const whole = (notes: Chord['notes']): Chord[] => [{ notes, length: 8 }];

const CHORDS: Chord[][] = [
  whole(F), whole(C), whole(Dm), whole(Bb),
  whole(Gm), whole(C), whole(F), whole(C),
  whole(Dm), whole(Am), whole(Bb), whole(F),
  whole(Gm), whole(C), [{ notes: Bb, length: 4 }, { notes: C, length: 4 }], whole(F),
];

const MELODY: Phrase[] = [
  [[69, 2], [72, 2], [77, 3], [76, 1]],
  [[74, 2], [72, 2], [67, 4]],
  [[69, 2], [74, 2], [77, 2], [76, 2]],
  [[74, 3], [72, 1], [70, 4]],
  [[67, 2], [70, 2], [74, 2], [77, 2]],
  [[76, 3], [74, 1], [72, 2], [null, 2]],
  [[77, 2], [81, 2], [79, 2], [77, 2]],
  [[76, 2], [79, 2], [72, 4]],
  [[77, 3], [76, 1], [74, 2], [69, 2]],
  [[72, 2], [76, 2], [81, 4]],
  [[74, 2], [77, 2], [70, 2], [74, 2]],
  [[72, 3], [69, 1], [65, 4]],
  [[70, 2], [74, 2], [79, 3], [77, 1]],
  [[76, 2], [79, 2], [76, 2], [72, 2]],
  [[74, 2], [77, 2], [76, 2], [79, 2]],
  [[77, 6], [null, 2]],
];

const TOTAL_STEPS = MELODY.length * STEPS_PER_BAR;

type NoteEvent = { midi: number; steps: number };

/** ステップ (8 分音符) ごとに鳴らす音を前計算しておく */
const SCORE = (() => {
  const lead: Array<NoteEvent | null> = Array(TOTAL_STEPS).fill(null);
  const chordAt: Array<Chord['notes']> = Array(TOTAL_STEPS);

  MELODY.forEach((phrase, bar) => {
    let step = bar * STEPS_PER_BAR;
    for (const [midi, steps] of phrase) {
      if (midi !== null) lead[step] = { midi, steps };
      step += steps;
    }
  });

  CHORDS.forEach((chords, bar) => {
    let step = bar * STEPS_PER_BAR;
    for (const chord of chords) {
      for (let i = 0; i < chord.length; i++) chordAt[step + i] = chord.notes;
      step += chord.length;
    }
  });

  return { lead, chordAt };
})();

/** アルペジオ: 根音・3 度・5 度・オクターブを上下する */
const ARPEGGIO = [0, 1, 2, 3, 2, 1, 0, 1];

const midiToHz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

// ── 再生エンジン ──

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let echoIn: GainNode | null = null;
let schedulerId: number | null = null;
let nextStepTime = 0;
let step = 0;
let playing = false;

const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD = 0.12;
const MASTER_VOLUME = 0.32;

function getContext(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();

  master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);

  // メロディに薄くかける残響 (ディレイ + フィードバック)
  echoIn = ctx.createGain();
  echoIn.gain.value = 0.28;
  const delay = ctx.createDelay(1);
  delay.delayTime.value = EIGHTH * 3;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.3;
  echoIn.connect(delay);
  delay.connect(feedback);
  feedback.connect(delay);
  delay.connect(master);

  return ctx;
}

function tone(
  audio: AudioContext,
  options: {
    wave: Wave;
    hz: number;
    start: number;
    duration: number;
    volume: number;
    attack?: number;
    release?: number;
    cutoff?: number;
    echo?: boolean;
    destination?: AudioNode;
  },
): void {
  const { wave, hz, start, duration, volume, attack = 0.01, release = 0.08, cutoff, echo } = options;
  const osc = audio.createOscillator();
  osc.type = wave;
  osc.frequency.value = hz;

  const env = audio.createGain();
  env.gain.setValueAtTime(0, start);
  env.gain.linearRampToValueAtTime(volume, start + attack);
  env.gain.setValueAtTime(volume * 0.7, start + Math.max(attack, duration - release));
  env.gain.linearRampToValueAtTime(0, start + duration);

  let head: AudioNode = osc;
  if (cutoff) {
    const filter = audio.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    osc.connect(filter);
    head = filter;
  }
  const destination = options.destination ?? master;
  if (!destination) return;
  head.connect(env);
  env.connect(destination);
  if (echo && echoIn) env.connect(echoIn);

  osc.start(start);
  osc.stop(start + duration + 0.02);
}

function scheduleStep(audio: AudioContext, index: number, time: number): void {
  const lead = SCORE.lead[index];
  if (lead) {
    tone(audio, {
      wave: 'square',
      hz: midiToHz(lead.midi),
      start: time,
      duration: lead.steps * EIGHTH * 0.95,
      volume: 0.075,
      cutoff: 2600,
      echo: true,
    });
  }

  const chord = SCORE.chordAt[index];
  const position = ARPEGGIO[index % STEPS_PER_BAR];
  const arpMidi = position === 3 ? chord[0] + 12 : chord[position];
  tone(audio, {
    wave: 'triangle',
    hz: midiToHz(arpMidi + 12),
    start: time,
    duration: EIGHTH * 1.6,
    volume: 0.05,
    release: EIGHTH * 1.2,
  });

  // ベース: 1 拍目に根音、3 拍目に 5 度
  if (index % 4 === 0) {
    const bass = index % STEPS_PER_BAR === 0 ? chord[0] : chord[2];
    tone(audio, {
      wave: 'triangle',
      hz: midiToHz(bass - 12),
      start: time,
      duration: EIGHTH * 3.6,
      volume: 0.13,
    });
  }
}

function scheduler(): void {
  if (!ctx) return;
  while (nextStepTime < ctx.currentTime + SCHEDULE_AHEAD) {
    scheduleStep(ctx, step, nextStepTime);
    nextStepTime += EIGHTH;
    step = (step + 1) % TOTAL_STEPS;
  }
}

function onVisibilityChange(): void {
  if (!ctx || !playing) return;
  if (document.hidden) {
    void ctx.suspend();
  } else {
    void ctx.resume();
  }
}

/** BGM を再生する。ユーザー操作 (クリック等) の中から呼ぶこと */
export function startBgm(): void {
  const audio = getContext();
  if (!audio || !master || playing) return;
  playing = true;
  void audio.resume();

  const now = audio.currentTime;
  master.gain.cancelScheduledValues(now);
  master.gain.setValueAtTime(master.gain.value, now);
  master.gain.linearRampToValueAtTime(MASTER_VOLUME, now + 1.5);

  step = 0;
  nextStepTime = now + 0.1;
  schedulerId = window.setInterval(scheduler, LOOKAHEAD_MS);
  document.addEventListener('visibilitychange', onVisibilityChange);
}

/** BGM をフェードアウトして止める */
export function stopBgm(): void {
  if (!ctx || !master || !playing) return;
  playing = false;
  document.removeEventListener('visibilitychange', onVisibilityChange);

  const now = ctx.currentTime;
  master.gain.cancelScheduledValues(now);
  master.gain.setValueAtTime(master.gain.value, now);
  master.gain.linearRampToValueAtTime(0, now + 0.4);

  if (schedulerId !== null) {
    window.clearInterval(schedulerId);
    schedulerId = null;
  }
}

export function isBgmPlaying(): boolean {
  return playing;
}

// ── 効果音 ──

export type Sfx = 'cursor' | 'confirm';

let lastCursorAt = 0;

/** メニュー操作の効果音 (短い矩形波のブリップ) */
export function playSfx(name: Sfx): void {
  const audio = getContext();
  if (!audio || audio.state !== 'running') return;

  const now = audio.currentTime;
  if (name === 'cursor') {
    // 連続ホバーでうるさくならないよう間引く
    if (now - lastCursorAt < 0.06) return;
    lastCursorAt = now;
    tone(audio, {
      wave: 'square',
      hz: 1568,
      start: now,
      duration: 0.04,
      volume: 0.05,
      attack: 0.002,
      release: 0.02,
      destination: audio.destination,
    });
    return;
  }

  [1175, 1760].forEach((hz, i) => {
    tone(audio, {
      wave: 'square',
      hz,
      start: now + i * 0.06,
      duration: 0.07,
      volume: 0.06,
      attack: 0.002,
      release: 0.03,
      destination: audio.destination,
    });
  });
}
