import { describe, expect, it } from 'vitest';
import { buildPortal, hole, radius, view } from './portal';

const W = 1280;
const H = 720;
const make = (seed = 7) => buildPortal(900, 300, W, H, seed);

describe('the portal', () => {
	it('is the same portal for the same seed', () => {
		expect(hole(make(), 1, 0, 2)).toBe(hole(make(), 1, 0, 2));
		expect(hole(make(1), 1, 0, 2)).not.toBe(hole(make(2), 1, 0, 2));
	});

	it('stays shut while the cracks spread, then opens to its size', () => {
		const fx = make();
		expect(radius(fx, 0, 0)).toBe(0);
		expect(radius(fx, 0.1, 0)).toBe(0);
		expect(radius(fx, 1, 0)).toBeCloseTo(fx.size);
		expect(hole(fx, 0.05, 0, 0)).toBe('');
	});

	it('opens around the cursor', () => {
		const fx = make();
		hole(fx, 1, 0, 0);
		const at = (x: number, y: number) => fx.open[Math.floor(y / fx.cell) * fx.cols + Math.floor(x / fx.cell)];
		expect(at(900, 300)).toBe(1);
		expect(at(100, 600)).toBe(0);
	});

	it('swallows the whole page after a click', () => {
		const fx = make();
		expect(radius(fx, 1, 1)).toBeGreaterThan(fx.far);
		hole(fx, 0.2, 1, 3);
		expect(fx.open.every((cube) => cube === 1)).toBe(true);
	});

	it('shows the site small in the portal, and full size once swallowed', () => {
		const fx = make();
		const small = view(fx, 0, W, H);
		expect(small.k).toBeLessThan(1);
		// The site's middle sits on the portal's centre.
		expect(W / 2 + small.x).toBe(900);
		expect(H / 2 + small.y).toBe(300);
		const full = view(fx, 1, W, H);
		expect(full.k).toBe(1);
		expect(full.x).toBeCloseTo(0);
		expect(full.y).toBeCloseTo(0);
	});
});
