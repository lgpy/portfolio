// Sound for the portal, made on the spot with Web Audio: square waves and crunchy noise, to
// match the cubes. No audio files.
//
// Browsers only let a page make sound once the visitor has clicked or pressed a key on it, so
// a portal opened by a first hover is silent; everything after the first click has sound.

/** Where a voice plays: the clock it schedules against and the node it feeds. */
export type Out = { ctx: BaseAudioContext; to: AudioNode };

/** `p` at which the portal itself opens; before it there are only cracks. Matches portal.ts' radius. */
const OPEN_AT = 0.1;
const UP = [220, 330, 440, 660, 880];
const DOWN = [660, 440, 294, 196];
const SPARKLES = [1319, 1568, 1760, 2093, 2637];

/** A second of noise with each value held for a few samples, which makes it gritty. */
export function crunch(ctx: BaseAudioContext) {
	const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
	const data = buffer.getChannelData(0);
	let held = 0;
	for (let i = 0; i < data.length; i++) {
		if (i % 4 === 0) held = Math.random() * 2 - 1;
		data[i] = held;
	}
	return buffer;
}

/** One note that dies away. */
export function blip({ ctx, to }: Out, at: number, freq: number, length: number, level: number) {
	const osc = ctx.createOscillator();
	const gain = ctx.createGain();
	osc.type = 'square';
	osc.frequency.setValueAtTime(freq, at);
	gain.gain.setValueAtTime(level, at);
	gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
	osc.connect(gain).connect(to);
	osc.start(at);
	osc.stop(at + length + 0.02);
}

/** A crack: a click of noise with a high blip on top. */
export function tick(out: Out, noise: AudioBuffer, at: number) {
	const { ctx, to } = out;
	const src = ctx.createBufferSource();
	const high = ctx.createBiquadFilter();
	const gain = ctx.createGain();
	src.buffer = noise;
	high.type = 'highpass';
	high.frequency.value = 1800;
	gain.gain.setValueAtTime(0.16, at);
	gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
	src.connect(high).connect(gain).connect(to);
	src.start(at, Math.random() * 0.9, 0.06);
	blip(out, at, 900 + Math.random() * 1500, 0.045, 0.05);
}

/** A quick run of notes: up as the portal opens, down as it shuts. */
export function chime(out: Out, at: number, notes: number[], step: number, level: number) {
	notes.forEach((freq, i) => blip(out, at + i * step, freq, step * 1.8, level));
}

/** The page being swallowed: a thump, a rush of noise sweeping up, and a rising tone. */
export function whoosh({ ctx, to }: Out, noise: AudioBuffer, at: number, length: number) {
	const src = ctx.createBufferSource();
	const band = ctx.createBiquadFilter();
	const rush = ctx.createGain();
	src.buffer = noise;
	src.loop = true;
	band.type = 'bandpass';
	band.Q.value = 1.2;
	band.frequency.setValueAtTime(300, at);
	band.frequency.exponentialRampToValueAtTime(6000, at + length);
	rush.gain.setValueAtTime(0.0001, at);
	rush.gain.exponentialRampToValueAtTime(0.3, at + length * 0.7);
	rush.gain.exponentialRampToValueAtTime(0.0001, at + length);
	src.connect(band).connect(rush).connect(to);
	src.start(at);
	src.stop(at + length + 0.02);

	const thump = ctx.createOscillator();
	const hit = ctx.createGain();
	thump.frequency.setValueAtTime(140, at);
	thump.frequency.exponentialRampToValueAtTime(40, at + 0.25);
	hit.gain.setValueAtTime(0.4, at);
	hit.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
	thump.connect(hit).connect(to);
	thump.start(at);
	thump.stop(at + 0.32);

	const riser = ctx.createOscillator();
	const lift = ctx.createGain();
	riser.type = 'square';
	riser.frequency.setValueAtTime(110, at);
	riser.frequency.exponentialRampToValueAtTime(880, at + length);
	lift.gain.setValueAtTime(0.05, at);
	lift.gain.exponentialRampToValueAtTime(0.0001, at + length);
	riser.connect(lift).connect(to);
	riser.start(at);
	riser.stop(at + length + 0.02);
}

/** The portal's hum: three low voices through a filter that opens as the portal does. */
export function startHum({ ctx, to }: Out) {
	const gain = ctx.createGain();
	const filter = ctx.createBiquadFilter();
	gain.gain.value = 0;
	filter.type = 'lowpass';
	filter.frequency.value = 200;
	filter.Q.value = 4;
	const voices = (
		[
			['sawtooth', 1],
			['square', 1.007],
			['sine', 0.5]
		] as const
	).map(([type, ratio]) => {
		const osc = ctx.createOscillator();
		osc.type = type;
		osc.frequency.value = 55 * ratio;
		osc.connect(filter);
		osc.start();
		return { osc, ratio };
	});
	// A slow wobble on the filter keeps it alive.
	const wobble = ctx.createOscillator();
	const depth = ctx.createGain();
	wobble.frequency.value = 6;
	depth.gain.value = 120;
	wobble.connect(depth).connect(filter.frequency);
	wobble.start();
	filter.connect(gain).connect(to);

	return {
		/** Follow the portal: higher and brighter as it opens (`p`), then up and away as it swallows (`s`). */
		set(p: number, s: number, at: number) {
			const freq = 55 * (1 + 0.5 * p) * (1 + 2 * s * s);
			for (const { osc, ratio } of voices) osc.frequency.setTargetAtTime(freq * ratio, at, 0.04);
			filter.frequency.setTargetAtTime(200 + 1300 * p + 3000 * s, at, 0.05);
			gain.gain.setTargetAtTime(0.14 * Math.min(1, p * 1.5) * (1 - 0.5 * s), at, 0.05);
		},
		stop(at: number) {
			gain.gain.setTargetAtTime(0, at, 0.04);
			for (const { osc } of voices) osc.stop(at + 0.3);
			wobble.stop(at + 0.3);
		}
	};
}

/** The portal's sound, driven by the same `p` and `s` as its picture. */
export function createSfx() {
	let ctx: AudioContext | undefined;
	let master: GainNode | undefined;
	let noise: AudioBuffer | undefined;
	let allowed = false;
	let hum: ReturnType<typeof startHum> | undefined;
	let lastP = 0;
	let swallowing = false;
	/** The `p` values still to come at which a crack sounds. */
	let cracks: number[] = [];
	let nextSparkle = 0;
	let idle: ReturnType<typeof setTimeout> | undefined;

	/** Somewhere to play, or nothing while the browser still forbids it. */
	function live(): (Out & { noise: AudioBuffer }) | undefined {
		if (!allowed || typeof AudioContext === 'undefined') return;
		if (!ctx) {
			ctx = new AudioContext();
			master = ctx.createGain();
			master.gain.value = 0.5;
			master.connect(ctx.destination);
			noise = crunch(ctx);
		}
		if (ctx.state === 'suspended') void ctx.resume();
		// Anything scheduled on a stopped clock would all go off at once when it restarts.
		return ctx.state === 'running' && master && noise ? { ctx, to: master, noise } : undefined;
	}

	return {
		/** The visitor clicked or pressed a key, so the browser will now let the page make sound. */
		allow() {
			allowed = true;
		},

		/** A portal is opening, or opening again. */
		begin() {
			clearTimeout(idle);
			cracks = Array.from({ length: 7 }, () => 0.01 + Math.random() * 0.44)
				.filter((at) => at > lastP)
				.sort((a, b) => a - b);
		},

		/** Call every frame with the portal's progress. */
		frame(p: number, s: number) {
			const out = live();
			if (out) {
				const now = out.ctx.currentTime;
				hum ??= startHum(out);
				hum.set(p, s, now);
				if (p > lastP) {
					while (cracks.length && cracks[0] <= p) {
						cracks.shift();
						tick(out, out.noise, now);
					}
					if (lastP < OPEN_AT && p >= OPEN_AT) chime(out, now, UP, 0.05, 0.08);
				} else if (lastP >= OPEN_AT && p < OPEN_AT && s === 0) {
					chime(out, now, DOWN, 0.04, 0.07);
				}
				if (p > 0.5 && s === 0 && now >= nextSparkle) {
					blip(out, now, SPARKLES[Math.floor(Math.random() * SPARKLES.length)], 0.08, 0.02);
					nextSparkle = now + 0.12 + Math.random() * 0.35;
				}
				if (s > 0 && !swallowing) {
					swallowing = true;
					whoosh(out, out.noise, now, 0.7);
				}
			}
			lastP = p;
		},

		/** The portal is gone. */
		end() {
			if (ctx) hum?.stop(ctx.currentTime);
			hum = undefined;
			lastP = 0;
			swallowing = false;
			clearTimeout(idle);
			// Stop the audio clock while nothing plays; `live` restarts it.
			idle = setTimeout(() => void ctx?.suspend(), 600);
		}
	};
}
