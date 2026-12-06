<script lang="ts">
	import { onMount } from 'svelte';
	import { reducedMotion } from '#lib/eggs/state.svelte.js';
	import { buildPortal, hole, paint, portalSize, view, type Portal } from './portal.js';
	import { createSfx } from './sfx.js';

	// Hover a link marked `data-portal` and a portal of cubes tears open at the cursor, with
	// the link's real page inside it. Move away and it closes; click and it swallows this page,
	// then the browser goes there. The geometry and the drawing live in portal.ts, the sound in sfx.ts.
	//
	// Only pages that allow being framed can show through, so GitHub links are not marked.

	/** Seconds to open fully, to close again, and to swallow the page after a click. */
	const OPEN_S = 1.6;
	const CLOSE_S = 0.45;
	const SWALLOW_S = 0.7;
	const HEX = /^#[0-9a-f]{6}$/i;

	/** Every page hovered so far keeps its frame, so coming back to a link is instant. */
	let urls = $state<string[]>([]);
	let current = $state<string>();
	let loaded = $state<Record<string, boolean>>({});
	let active = $state(false);

	let behind = $state<HTMLDivElement>();
	let site = $state<HTMLDivElement>();
	let canvas = $state<HTMLCanvasElement>();

	onMount(() => {
		let fx: Portal | undefined;
		let ctx: CanvasRenderingContext2D | null = null;
		let scale = 1;
		let accent = '#fafafa';
		/** How open the portal is, and how far through swallowing the page, both 0..1. */
		let p = 0;
		let s = 0;
		let hovering = false;
		/** Where the click is taking us, once there has been one. */
		let going: string | undefined;
		let raf = 0;
		let last = 0;
		const sfx = createSfx();

		const linkOf = (target: EventTarget | null) =>
			target instanceof Element ? target.closest<HTMLAnchorElement>('a[data-portal]') : null;

		/** Open a portal to `a` at (x, y), or keep the one already open. False if there is to be none. */
		function begin(a: HTMLAnchorElement, x: number, y: number) {
			if (going || reducedMotion() || !canvas) return false;
			if (!fx) {
				scale = Math.min(2, devicePixelRatio || 1);
				canvas.width = Math.round(innerWidth * scale);
				canvas.height = Math.round(innerHeight * scale);
				ctx = canvas.getContext('2d');
				ctx?.setTransform(scale, 0, 0, scale, 0, 0);
				// Open at the cursor, nudged inwards so the whole portal is on screen.
				const size = portalSize(innerWidth, innerHeight);
				const inside = (v: number, margin: number, max: number) => Math.max(Math.min(margin, max / 2), Math.min(max - margin, v));
				const ox = inside(x, size, innerWidth);
				const oy = inside(y, size * 1.25, innerHeight);
				fx = buildPortal(ox, oy, innerWidth, innerHeight, (Math.random() * 2 ** 31) | 0);
			}
			const own = getComputedStyle(a).getPropertyValue('--accent').trim();
			accent = HEX.test(own) ? own : '#fafafa';
			if (!urls.includes(a.href)) urls.push(a.href);
			current = a.href;
			hovering = true;
			active = true;
			sfx.begin();
			if (!raf) {
				last = performance.now();
				raf = requestAnimationFrame(tick);
			}
			return true;
		}

		function stop() {
			cancelAnimationFrame(raf);
			raf = 0;
			fx = undefined;
			p = s = 0;
			hovering = false;
			going = undefined;
			active = false;
			sfx.end();
			if (behind) behind.style.clipPath = '';
		}

		function tick(now: number) {
			raf = 0;
			if (!fx || !ctx || !behind || !site) return stop();
			const dt = Math.min(0.05, (now - last) / 1000);
			last = now;
			p = Math.max(0, Math.min(1, p + (hovering || going ? dt / OPEN_S : -dt / CLOSE_S)));
			if (going) s = Math.min(1, s + dt / SWALLOW_S);
			if (p === 0 && !hovering && !going) return stop();
			sfx.frame(p, s);

			const time = now / 1000;
			const d = hole(fx, p, s, time);
			behind.style.clipPath = s >= 1 ? 'none' : d ? `path("${d}")` : '';
			const v = view(fx, s, innerWidth, innerHeight);
			site.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.k})`;
			paint(ctx, fx, p, s, time, accent, fx.cell * 1.4 * scale);

			// Swallowed: the site already fills the screen, so the real navigation is seamless.
			if (going && s >= 1) location.href = going;
			else raf = requestAnimationFrame(tick);
		}

		function over(event: PointerEvent) {
			if (event.pointerType === 'touch') return;
			const a = linkOf(event.target);
			if (a && !a.contains(event.relatedTarget as Node | null)) begin(a, event.clientX, event.clientY);
		}

		function out(event: PointerEvent) {
			const a = linkOf(event.target);
			if (a && !a.contains(event.relatedTarget as Node | null)) hovering = false;
		}

		function click(event: MouseEvent) {
			const a = linkOf(event.target);
			// A new tab or window is the browser's business.
			const elsewhere = event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
			if (!a || event.defaultPrevented || elsewhere || (a.target && a.target !== '_self')) return;
			// A keyboard "click" has no position: open from the link itself.
			const box = a.getBoundingClientRect();
			const keyed = event.detail === 0;
			const x = keyed ? box.left + box.width / 2 : event.clientX;
			const y = keyed ? box.top + box.height / 2 : event.clientY;
			if (!begin(a, x, y)) return;
			event.preventDefault();
			going = a.href;
		}

		// Back from the site with this page restored as it was left: put the wall back up.
		const shown = (event: PageTransitionEvent) => {
			if (event.persisted) stop();
		};
		// The grid was cut for the old window size.
		const resized = () => {
			if (!going) stop();
		};

		document.addEventListener('pointerover', over);
		document.addEventListener('pointerout', out);
		document.addEventListener('click', click);
		document.addEventListener('pointerdown', sfx.allow);
		document.addEventListener('keydown', sfx.allow);
		addEventListener('pageshow', shown);
		addEventListener('resize', resized);
		return () => {
			stop();
			document.removeEventListener('pointerover', over);
			document.removeEventListener('pointerout', out);
			document.removeEventListener('click', click);
			document.removeEventListener('pointerdown', sfx.allow);
			document.removeEventListener('keydown', sfx.allow);
			removeEventListener('pageshow', shown);
			removeEventListener('resize', resized);
		};
	});
</script>

<div class="portal" class:active aria-hidden="true">
	<div class="behind" bind:this={behind}>
		<div class="site" bind:this={site}>
			<!-- One frame per page, never re-pointed: changing a frame's address would add to the Back button's history. -->
			{#each urls as url (url)}
				<iframe
					src={url}
					title=""
					tabindex="-1"
					inert
					sandbox="allow-scripts allow-same-origin"
					class:on={url === current}
					class:loaded={loaded[url]}
					onload={() => (loaded[url] = true)}
				></iframe>
			{/each}
		</div>
	</div>
	<canvas bind:this={canvas}></canvas>
</div>

<style>
	.portal {
		position: fixed;
		inset: 0;
		z-index: 90;
		pointer-events: none;
		visibility: hidden;
	}

	.portal.active {
		visibility: visible;
	}

	/* The dark behind the portal until the site has loaded. Clipped to nothing until a frame says otherwise. */
	.behind {
		position: absolute;
		inset: 0;
		overflow: hidden;
		background: oklch(0.1 0 0);
		clip-path: inset(50%);
	}

	.site {
		position: absolute;
		inset: 0;
		transform-origin: 50% 50%;
		will-change: transform;
	}

	iframe {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		border: 0;
		opacity: 0;
		transition: opacity 250ms;
	}

	iframe.on.loaded {
		opacity: 1;
	}

	canvas {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
	}
</style>
