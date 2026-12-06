// The voxel portal that opens on a project's "site" link. The page is treated as a wall of
// cubes: this works out which cubes are gone at a moment (the hole the site shows through)
// and draws the effects around it. Everything here is a pure function of the hover progress
// `p`, the swallow progress `s` and the clock, so it runs backwards as readily as forwards.

const TAU = Math.PI * 2;
/** The portal is taller than wide. */
const SQUASH = 0.8;

const fract = (x: number) => x - Math.floor(x);
/** A cheap hash to 0..1, for things that blink. */
const flick = (x: number) => fract(Math.sin(x * 12.9898) * 43758.5453);

type Point = { x: number; y: number; d: number; a: number };
type Line = { pts: Point[]; len: number; t0: number };

export type Portal = {
	ox: number;
	oy: number;
	/** Side of one cube, in pixels. */
	cell: number;
	cols: number;
	rows: number;
	/** Half the open portal's height. */
	size: number;
	/** The farthest cube's distance, so the swallow knows when the page is covered. */
	far: number;
	/** Per cube: squashed distance from the centre, angle, rim lumpiness, and a random 0..1. */
	dist: Float32Array;
	turn: Float32Array;
	edge: Float32Array;
	dice: Float32Array;
	/** Per cube: when a crack reaches it (0..1, Infinity if none does), and which crack. */
	crack: Float32Array;
	arc: Uint8Array;
	/** Five random numbers per particle. */
	bits: number[][];
	/** Per cube: 1 if it is gone. `hole` fills this in for `paint` to read. */
	open: Uint8Array;
};

function rng(seed: number) {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Smooth noise over the grid, 0..1, so the rim is lumpy instead of a clean oval. */
function noise(rand: () => number, cols: number, rows: number, step: number) {
	const gw = Math.ceil(cols / step) + 2;
	const gh = Math.ceil(rows / step) + 2;
	const g = Float32Array.from({ length: gw * gh }, rand);
	return (c: number, r: number) => {
		const x = c / step;
		const y = r / step;
		const x0 = Math.floor(x);
		const y0 = Math.floor(y);
		const fx = x - x0;
		const fy = y - y0;
		const u = fx * fx * (3 - 2 * fx);
		const v = fy * fy * (3 - 2 * fy);
		const a = g[y0 * gw + x0];
		const b = g[y0 * gw + x0 + 1];
		const c2 = g[(y0 + 1) * gw + x0];
		const d = g[(y0 + 1) * gw + x0 + 1];
		return a + (b - a) * u + (c2 - a) * v + (a - b - c2 + d) * u * v;
	};
}

/** Jagged lines out from (ox, oy), some with a branch. `t0` is when a line starts growing. */
function crackLines(rand: () => number, ox: number, oy: number, reach: number, cell: number) {
	const lines: Line[] = [];
	const walk = (x: number, y: number, a: number, len: number, t0: number) => {
		const n = Math.max(1, Math.ceil(len / (cell * 2.5)));
		const step = len / n;
		const pts: Point[] = [{ x, y, d: 0, a }];
		for (let k = 1; k <= n; k++) {
			a += (rand() - 0.5) * 0.9;
			x += Math.cos(a) * step;
			y += Math.sin(a) * step;
			pts.push({ x, y, d: k * step, a });
		}
		const line = { pts, len, t0 };
		lines.push(line);
		return line;
	};
	const count = 6 + Math.floor(rand() * 3);
	const base = rand() * TAU;
	for (let i = 0; i < count; i++) {
		const main = walk(ox, oy, base + ((i + (rand() - 0.5) * 0.6) * TAU) / count, reach * (0.4 + 0.6 * rand()), 0);
		if (main.pts.length < 4 || rand() > 0.7) continue;
		const from = main.pts[1 + Math.floor(rand() * (main.pts.length - 2))];
		const side = rand() < 0.5 ? -1 : 1;
		walk(from.x, from.y, from.a + side * (0.5 + 0.4 * rand()), (main.len - from.d) * (0.5 + 0.5 * rand()), from.d / main.len);
	}
	return lines;
}

/** Half the height of an open portal on a w×h page. */
export const portalSize = (w: number, h: number) => Math.min(190, Math.min(w, h) * 0.24);

/** Everything random about one portal at (ox, oy) on a w×h page cut into `cell`-sized cubes. */
export function buildPortal(
	ox: number,
	oy: number,
	w: number,
	h: number,
	seed: number,
	{ cell = 20, size = portalSize(w, h) } = {}
): Portal {
	const rand = rng(seed);
	const cols = Math.ceil(w / cell);
	const rows = Math.ceil(h / cell);
	const n = cols * rows;
	const lump = noise(rand, cols, rows, 3);
	const lines = crackLines(rand, ox, oy, size * 2.3, cell);
	const dist = new Float32Array(n);
	const turn = new Float32Array(n);
	const edge = new Float32Array(n);
	const dice = new Float32Array(n);
	const crack = new Float32Array(n).fill(Infinity);
	const arc = new Uint8Array(n);
	let far = 0;
	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			const k = r * cols + c;
			const x = (c + 0.5) * cell;
			const y = (r + 0.5) * cell;
			dist[k] = Math.hypot((x - ox) / SQUASH, y - oy);
			turn[k] = Math.atan2(y - oy, x - ox);
			edge[k] = lump(c, r) - 0.5;
			dice[k] = rand();
			far = Math.max(far, dist[k]);
			lines.forEach((line, index) => {
				for (let i = 1; i < line.pts.length; i++) {
					const A = line.pts[i - 1];
					const B = line.pts[i];
					const dx = B.x - A.x;
					const dy = B.y - A.y;
					const t = Math.max(0, Math.min(1, ((x - A.x) * dx + (y - A.y) * dy) / (dx * dx + dy * dy || 1)));
					if (Math.hypot(x - A.x - dx * t, y - A.y - dy * t) > cell * 0.6) continue;
					const when = line.t0 + (1 - line.t0) * ((A.d + (B.d - A.d) * t) / line.len);
					if (when < crack[k]) {
						crack[k] = when;
						arc[k] = index;
					}
				}
			});
		}
	}
	const bits = Array.from({ length: 84 }, () => [rand(), rand(), rand(), rand(), rand()]);
	return { ox, oy, cell, cols, rows, size, far, dist, turn, edge, dice, crack, arc, bits, open: new Uint8Array(n) };
}

/**
 * Portal radius for hover `p` (0..1) and, after a click, `s` (0..1): nothing while the cracks
 * spread, then it pops open with a little overshoot, then it swallows the page.
 */
export function radius(fx: Portal, p: number, s: number) {
	const q = Math.max(0, Math.min(1, (p - 0.1) / 0.9)) - 1;
	const open = q <= -1 ? 0 : fx.size * (1 + 2.7 * q * q * q + 1.7 * q * q);
	return open + (fx.far * 1.3 - open) * s * s;
}

/**
 * Where the site sits behind the hole: shrunk and centred on the portal so the page reads
 * through it, growing to full size as the portal swallows the screen. `w`×`h` is the page.
 */
export function view(fx: Portal, s: number, w: number, h: number) {
	const e = s * s * (3 - 2 * s);
	const small = Math.min(1, (fx.size * 2.3) / h);
	return { x: (fx.ox - w / 2) * (1 - e), y: (fx.oy - h / 2) * (1 - e), k: small + (1 - small) * e };
}

/** Works out which cubes are gone at this moment and returns the hole as an SVG path. */
export function hole(fx: Portal, p: number, s: number, time: number) {
	const { cols, rows, cell, open } = fx;
	const R = radius(fx, p, s);
	for (let k = 0; k < open.length; k++) {
		const wobble = 0.22 * fx.edge[k] + 0.05 * Math.sin(time * 5 + fx.dice[k] * TAU);
		open[k] = s >= 1 || fx.dist[k] < R * (1 + wobble) ? 1 : 0;
	}
	let d = '';
	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			if (!open[r * cols + c]) continue;
			const start = c;
			while (c + 1 < cols && open[r * cols + c + 1]) c++;
			const run = (c - start + 1) * cell;
			d += `M${start * cell} ${r * cell}h${run}v${cell}h${-run}Z`;
		}
	}
	return d;
}

/**
 * Draws the effects around the hole. Call after `hole` for the same moment. `accent` is
 * #rrggbb; `glow` is the blur radius in canvas pixels, which the context's scale does not touch.
 */
export function paint(
	ctx: CanvasRenderingContext2D,
	fx: Portal,
	p: number,
	s: number,
	time: number,
	accent: string,
	glow = fx.cell * 1.4
) {
	const { ox, oy, cols, rows, cell: C, open } = fx;
	const R = radius(fx, p, s);
	const rgb = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16));
	/** The accent, `white` of the way to white, at alpha `a`. */
	const col = (white: number, a: number) =>
		`rgba(${rgb.map((v) => Math.round(v + (255 - v) * white)).join(',')},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
	ctx.clearRect(0, 0, cols * C, rows * C);
	if (p <= 0 && s <= 0) return;
	const power = Math.min(1, p / 0.12) * (1 - s * s);
	const grown = Math.min(1, R / (fx.size * 0.4));
	const gone = (c: number, r: number) => c >= 0 && r >= 0 && c < cols && r < rows && open[r * cols + c] === 1;

	// Glow around the rim.
	const reach = Math.max(R, C * 2) * 2.3;
	const inner = R * 0.55;
	ctx.save();
	ctx.translate(ox, oy);
	ctx.scale(SQUASH, 1);
	const halo = ctx.createRadialGradient(0, 0, inner, 0, 0, reach);
	halo.addColorStop(0, col(0, 0));
	halo.addColorStop(Math.min(0.9, (R - inner) / (reach - inner) + 0.02), col(0.1, 0.55 * power * (0.85 + 0.15 * Math.sin(time * 5))));
	halo.addColorStop(1, col(0, 0));
	ctx.fillStyle = halo;
	ctx.fillRect(-reach, -reach, reach * 2, reach * 2);
	ctx.restore();

	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			const k = r * cols + c;
			const x = c * C;
			const y = r * C;
			const t = fx.dist[k] / (R || 1);
			if (open[k]) {
				// Swirl just inside the rim; the middle stays clear so the site reads.
				if (t < 0.45 || s > 0.9) continue;
				const band = ((t - 0.45) / 0.55) ** 2;
				const spin = 0.5 + 0.5 * Math.sin(3 * fx.turn[k] + 7 * t - time * 4);
				ctx.fillStyle = col(0, band * (0.2 + 0.55 * spin) * (1 - s));
				ctx.fillRect(x, y, C, C);
			} else if (gone(c - 1, r) || gone(c + 1, r) || gone(c, r - 1) || gone(c, r + 1)) {
				// The rim: a ring of lit cubes.
				const hot = 0.5 + 0.5 * Math.sin(time * 9 + fx.dice[k] * TAU);
				ctx.shadowColor = col(0, 1);
				ctx.shadowBlur = glow;
				ctx.fillStyle = col(0.2 + 0.5 * hot, 1);
				ctx.fillRect(x, y, C, C);
				ctx.shadowBlur = 0;
				ctx.fillStyle = col(0.9, 0.9);
				ctx.fillRect(x, y, C, C * 0.2);
				ctx.fillStyle = 'rgba(0,0,0,0.28)';
				ctx.fillRect(x + C * 0.8, y, C * 0.2, C);
			} else if (fx.crack[k] < p * 2.5 && (p < 0.55 || flick(Math.floor(time * 9) + fx.arc[k] * 7.13) > 0.45)) {
				// Cracks first, then they keep sparking as arcs off the rim.
				ctx.shadowColor = col(0, 1);
				ctx.shadowBlur = glow;
				ctx.fillStyle = col(0.75, 0.95 * power);
				ctx.fillRect(x, y, C, C);
				ctx.shadowBlur = 0;
			} else if (t < 1.4 && flick(Math.floor(time * 7 + fx.dice[k] * 13) + k * 0.618) > 0.82) {
				// Embers blinking just outside the rim.
				ctx.fillStyle = col(0.05, 0.5 * power);
				ctx.fillRect(x, y, C, C);
			}
		}
	}

	// The first spark, before the portal opens.
	if (R < C * 2) {
		ctx.shadowColor = col(0, 1);
		ctx.shadowBlur = glow * 2;
		ctx.fillStyle = col(1, power);
		ctx.fillRect(Math.floor(ox / C) * C, Math.floor(oy / C) * C, C, C);
		ctx.shadowBlur = 0;
	}

	// Bits of the page spiralling in, and sparks thrown off the rim.
	const snap = (v: number) => Math.round(v / (C / 2)) * (C / 2);
	fx.bits.forEach((b, i) => {
		if (i % 6 === 0) {
			const phase = fract(time * 1.4 + b[0]);
			const far = R * (1 + phase * 1.1);
			const angle = b[3] * TAU;
			ctx.fillStyle = col(1, (1 - phase) * power * grown);
			ctx.fillRect(snap(ox + Math.cos(angle) * far * SQUASH), snap(oy + Math.sin(angle) * far), C * 0.45, C * 0.45);
			return;
		}
		const phase = fract(time * (0.3 + 0.5 * b[1]) + b[0]);
		const far = R * (2.5 - 1.65 * phase) * (0.8 + 0.4 * b[2]) + C;
		const angle = b[3] * TAU + phase * 5 + time * 0.5;
		const size = C * (0.85 - 0.45 * phase);
		const a = Math.sqrt(Math.sin(phase * Math.PI)) * power * grown;
		const x = snap(ox + Math.cos(angle) * far * SQUASH);
		const y = snap(oy + Math.sin(angle) * far);
		ctx.fillStyle = `rgba(0,0,0,${(0.35 * a).toFixed(3)})`;
		ctx.fillRect(x + size * 0.2, y + size * 0.2, size, size);
		ctx.fillStyle = b[4] < 0.3 ? col(1, a) : col(0.25, a);
		ctx.fillRect(x, y, size, size);
	});

	// A flash as the click lands.
	if (s > 0 && s < 0.3) {
		ctx.fillStyle = col(0.6, ((0.3 - s) / 0.3) * 0.4);
		ctx.fillRect(0, 0, cols * C, rows * C);
	}
}
