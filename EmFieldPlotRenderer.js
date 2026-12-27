/**
 * E-field X-Y plane (z = 0) visualization module for the Method of Moments wizard.
 * Adapted from render_full_wave.js to evaluate cell-center E-fields via
 * simService.getEFieldBySourceSegAtTargetPoint (weighted by segmentLength).
 */
(function attachEmFieldPlotRenderer() {
	const MAX_CANVAS_DIM = 700;
	const MIN_CANVAS_DIM = 220;
	const PERCENTILE_BUCKET_STEP = 0.05;
	const LINE_GRAPH_PERCENTILE_STEP = 0.01;
	const ANIMATION_STEP_DEGREES = 10;
	const MANUAL_STEP_DEGREES = 5;
	const ANIMATION_INTERVAL_MS = 120;
	const ARROW_DARK_RATIO_THRESHOLD = 0.4;
	const ARROW_DARK_STROKE = 'rgba(15, 23, 42, 0.96)';
	const ARROW_LIGHT_STROKE = 'rgba(255, 255, 255, 0.92)';
	const HOVER_ARROW_LENGTH_PX = 90;
	const HOVER_ARROW_DARK_STROKE = 'rgba(15, 23, 42, 1)';
	const HOVER_ARROW_LIGHT_STROKE = 'rgba(255, 255, 255, 0.98)';

	const colorStops = [
		{ t: 0.00, rgb: [0, 0, 180] },
		{ t: 0.15, rgb: [0, 120, 255] },
		{ t: 0.30, rgb: [0, 220, 255] },
		{ t: 0.45, rgb: [0, 255, 120] },
		{ t: 0.60, rgb: [180, 255, 0] },
		{ t: 0.75, rgb: [255, 220, 0] },
		{ t: 0.90, rgb: [255, 120, 0] },
		{ t: 1.00, rgb: [220, 0, 0] },
	];

	const lerp = (a, b, t) => a + (b - a) * t;

	const interpolateColor = (leftColor, rightColor, t) => [
		Math.round(lerp(leftColor[0], rightColor[0], t)),
		Math.round(lerp(leftColor[1], rightColor[1], t)),
		Math.round(lerp(leftColor[2], rightColor[2], t)),
	];

	const getColorForRatio = (ratio) => {
		const clamped = Math.max(0, Math.min(1, ratio));
		for (let i = 0; i < colorStops.length - 1; i++) {
			const left = colorStops[i];
			const right = colorStops[i + 1];
			if (clamped >= left.t && clamped <= right.t) {
				const localT = (clamped - left.t) / (right.t - left.t);
				return interpolateColor(left.rgb, right.rgb, localT);
			}
		}
		return colorStops[colorStops.length - 1].rgb;
	};

	const formatCompact = (value) => {
		if (!Number.isFinite(value)) return 'n/a';
		const absVal = Math.abs(value);
		if (absVal >= 1000 || (absVal > 0 && absVal < 0.01)) {
			return value.toExponential(2).replace('e+', 'e');
		}
		if (absVal >= 100) return value.toFixed(1);
		if (absVal >= 10) return value.toFixed(2);
		return value.toFixed(3);
	};

	const normalizePhase = (deg) => {
		const n = deg % 360;
		return n < 0 ? n + 360 : n;
	};

	const getPhaseProjection = (re, im, cosP, sinP) => re * cosP - im * sinP;

	const buildPercentileThresholds = (values, step = PERCENTILE_BUCKET_STEP) => {
		const bucketCount = Math.max(1, Math.round(1 / step));
		const sorted = Float32Array.from(values);
		sorted.sort();

		const thresholds = new Float32Array(bucketCount + 1);
		const lastIdx = sorted.length - 1;
		for (let i = 0; i <= bucketCount; i++) {
			const idx = Math.min(lastIdx, Math.floor((i / bucketCount) * lastIdx));
			thresholds[i] = sorted[idx];
		}
		return thresholds;
	};

	const getPercentileBucketRatio = (value, thresholds) => {
		const bucketCount = thresholds.length - 1;
		if (bucketCount <= 0) return 0;
		if (thresholds[0] === thresholds[bucketCount]) return 0.5;

		let low = 1;
		let high = bucketCount;
		while (low <= high) {
			const mid = (low + high) >> 1;
			if (value <= thresholds[mid]) {
				high = mid - 1;
			} else {
				low = mid + 1;
			}
		}
		const bucketIndex = Math.max(0, Math.min(bucketCount - 1, low - 1));
		return bucketCount === 1 ? 0.5 : bucketIndex / (bucketCount - 1);
	};

	const getPercentileValueFromSorted = (sortedValues, percentile) => {
		if (!sortedValues.length) return 0;
		const p = Math.min(100, Math.max(0, percentile));
		const idx = Math.min(sortedValues.length - 1, Math.floor((p / 100) * (sortedValues.length - 1)));
		return sortedValues[idx];
	};

	const getArrowStrokeStyle = (ratio, { showFieldMap = true, isHover = false } = {}) => {
		const light = isHover ? HOVER_ARROW_LIGHT_STROKE : ARROW_LIGHT_STROKE;
		const dark = isHover ? HOVER_ARROW_DARK_STROKE : ARROW_DARK_STROKE;
		if (!showFieldMap) return light;
		return ratio >= ARROW_DARK_RATIO_THRESHOLD ? dark : light;
	};

	const computeCanvasDimensions = (widthMeters, heightMeters) => {
		if (!(widthMeters > 0) || !(heightMeters > 0)) {
			return { width: MAX_CANVAS_DIM, height: MAX_CANVAS_DIM };
		}
		if (widthMeters >= heightMeters) {
			const h = Math.max(MIN_CANVAS_DIM, Math.round(MAX_CANVAS_DIM * (heightMeters / widthMeters)));
			return { width: MAX_CANVAS_DIM, height: h };
		}
		const w = Math.max(MIN_CANVAS_DIM, Math.round(MAX_CANVAS_DIM * (widthMeters / heightMeters)));
		return { width: w, height: MAX_CANVAS_DIM };
	};

	/**
	 * Extract flat segment descriptors from wireService + simService.solutionColumn
	 * so cell evaluation runs without per-call object allocations.
	 */
	const extractSolvedSegments = (wireService, simService) => {
		const sol = simService.solutionColumn;
		const totalN = wireService.totalNumSegments;
		if (!Array.isArray(sol) || sol.length < totalN * 2 || totalN <= 0) {
			throw new Error('No solved Method of Moments current distribution is available.');
		}

		const segments = [];
		const wires = [];

		for (const wireId in wireService.wireDataById) {
			const w = wireService.wireDataById[wireId];
			if (!w || !Array.isArray(w.segmentArr)) continue;

			const wireVec = [w.x2 - w.x1, w.y2 - w.y1, w.z2 - w.z1];
			const dL = w.segmentLength;
			const baseIdx = w.totalPrecedingSegments;

			let feedPoint = null;
			if (w.excitation && w.segmentArr[w.excitation.segmentIndex]) {
				const fs = w.segmentArr[w.excitation.segmentIndex];
				feedPoint = [fs.absXSegCenter, fs.absYSegCenter, fs.absZSegCenter];
			}
			wires.push({
				x1: w.x1, y1: w.y1, z1: w.z1,
				x2: w.x2, y2: w.y2, z2: w.z2,
				feedPoint,
			});

			for (let i = 0; i < w.segmentArr.length; i++) {
				const seg = w.segmentArr[i];
				const gIdx = baseIdx + i;
				segments.push({
					center: [seg.absXSegCenter, seg.absYSegCenter, seg.absZSegCenter],
					cx: seg.absXSegCenter,
					cy: seg.absYSegCenter,
					cz: seg.absZSegCenter,
					wireVec,
					iReal: sol[gIdx],
					iImag: sol[totalN + gIdx],
					segLen: dL,
				});
			}
		}

		return {
			segments,
			wires,
			frequency: simService.frequency,
			wavelength: simService.wavelength,
			wireRadius: wireService.radius || (simService.wavelength * 0.001),
		};
	};

	const PLANE_CONFIGS = {
		XY: {
			key: 'XY',
			label: 'X–Y plane',
			fixedCoord: 'z = 0',
			uAxis: 'X',
			vAxis: 'Y',
			wAxis: 'Z',
			euLabel: 'Ex',
			evLabel: 'Ey',
			ewLabel: 'Ez',
			toPoint: (u, v) => [u, v, 0],
			toClamped: (u, v, r) => [u, v, r],
			projectWire: (w) => ({
				u1: w.x1, v1: w.y1, u2: w.x2, v2: w.y2,
				fu: w.feedPoint ? w.feedPoint[0] : null,
				fv: w.feedPoint ? w.feedPoint[1] : null,
				offPlane: Math.abs(w.z1) > 1e-6 || Math.abs(w.z2) > 1e-6,
			}),
			pickField: (f) => ({ euR: f.exR, euI: f.exI, evR: f.eyR, evI: f.eyI, ewR: f.ezR, ewI: f.ezI }),
		},
		YZ: {
			key: 'YZ',
			label: 'Y–Z plane',
			fixedCoord: 'x = 0',
			uAxis: 'Z',
			vAxis: 'Y',
			wAxis: 'X',
			euLabel: 'Ez',
			evLabel: 'Ey',
			ewLabel: 'Ex',
			toPoint: (u, v) => [0, v, u],
			toClamped: (u, v, r) => [r, v, u],
			projectWire: (w) => ({
				u1: w.z1, v1: w.y1, u2: w.z2, v2: w.y2,
				fu: w.feedPoint ? w.feedPoint[2] : null,
				fv: w.feedPoint ? w.feedPoint[1] : null,
				offPlane: Math.abs(w.x1) > 1e-6 || Math.abs(w.x2) > 1e-6,
			}),
			pickField: (f) => ({ euR: f.ezR, euI: f.ezI, evR: f.eyR, evI: f.eyI, ewR: f.exR, ewI: f.exI }),
		},
		XZ: {
			key: 'XZ',
			label: 'X–Z plane',
			fixedCoord: 'y = 0',
			uAxis: 'X',
			vAxis: 'Z',
			wAxis: 'Y',
			euLabel: 'Ex',
			evLabel: 'Ez',
			ewLabel: 'Ey',
			toPoint: (u, v) => [u, 0, v],
			toClamped: (u, v, r) => [u, r, v],
			projectWire: (w) => ({
				u1: w.x1, v1: w.z1, u2: w.x2, v2: w.z2,
				fu: w.feedPoint ? w.feedPoint[0] : null,
				fv: w.feedPoint ? w.feedPoint[2] : null,
				offPlane: Math.abs(w.y1) > 1e-6 && Math.abs(w.y2) > 1e-6 && Math.sign(w.y1) === Math.sign(w.y2),
			}),
			pickField: (f) => ({ euR: f.exR, euI: f.exI, evR: f.ezR, evI: f.ezI, ewR: f.eyR, ewI: f.eyI }),
		},
	};

	const getPlaneConfig = (planeKey) => PLANE_CONFIGS[planeKey] || PLANE_CONFIGS.XY;

	/**
	 * Evaluate the complex E-field at cell center (u, v) in the chosen principal plane (XY, YZ, or XZ).
	 * Uses simService.getEFieldBySourceSegAtTargetPoint weighted by wireObj.segmentLength.
	 * If a cell center falls inside a wire's radius, offsets perpendicular to the slice plane
	 * by wireRadius for that segment to avoid the 1/R^3 axis singularity.
	 */
	const evaluateCellEField = (u, v, solved, simService, planeKey = 'XY') => {
		const planeCfg = getPlaneConfig(planeKey);
		const segments = solved.segments;
		const freq = solved.frequency;
		const rMin = Math.max(solved.wireRadius, 1e-9);
		const rMinSq = rMin * rMin;

		let exR = 0, exI = 0;
		let eyR = 0, eyI = 0;
		let ezR = 0, ezI = 0;

		const targetPt = planeCfg.toPoint(u, v);
		const clampedPt = planeCfg.toClamped(u, v, rMin);
		const tx = targetPt[0], ty = targetPt[1], tz = targetPt[2];

		for (let i = 0; i < segments.length; i++) {
			const s = segments[i];
			const dx = tx - s.cx;
			const dy = ty - s.cy;
			const dz = tz - s.cz;
			const distSq = dx * dx + dy * dy + dz * dz;
			const pt = distSq < rMinSq ? clampedPt : targetPt;

			const e = simService.getEFieldBySourceSegAtTargetPoint(
				s.center,
				s.wireVec,
				s.iReal,
				s.iImag,
				pt,
				freq
			);

			const dL = s.segLen;
			exR += e[0] * dL;
			exI += e[1] * dL;
			eyR += e[2] * dL;
			eyI += e[3] * dL;
			ezR += e[4] * dL;
			ezI += e[5] * dL;
		}

		const complexMag = Math.sqrt(
			exR * exR + exI * exI +
			eyR * eyR + eyI * eyI +
			ezR * ezR + ezI * ezI
		);

		return { exR, exI, eyR, eyI, ezR, ezI, complexMag };
	};

	const drawCenteredArrow = (ctx, cx, cy, ex, ey, totalLengthPx, { strokeStyle, lineWidth = 2 }) => {
		if (totalLengthPx <= 0) return;
		const mag = Math.hypot(ex, ey);
		if (mag <= 1e-12) return;

		const halfLen = totalLengthPx * 0.5;
		const dx = (ex / mag) * halfLen;
		const dy = (-ey / mag) * halfLen; // physical +Y points upward on screen
		const x0 = cx - dx;
		const y0 = cy - dy;
		const x1 = cx + dx;
		const y1 = cy + dy;
		const angle = Math.atan2(y1 - y0, x1 - x0);
		const headLen = Math.max(Math.min(totalLengthPx * 0.24, 11), 4);

		ctx.save();
		ctx.strokeStyle = strokeStyle;
		ctx.fillStyle = strokeStyle;
		ctx.lineWidth = lineWidth;
		ctx.lineCap = 'round';

		ctx.beginPath();
		ctx.moveTo(x0, y0);
		ctx.lineTo(x1, y1);
		ctx.stroke();

		ctx.beginPath();
		ctx.moveTo(x1, y1);
		ctx.lineTo(x1 - headLen * Math.cos(angle - Math.PI / 6), y1 - headLen * Math.sin(angle - Math.PI / 6));
		ctx.lineTo(x1 - headLen * Math.cos(angle + Math.PI / 6), y1 - headLen * Math.sin(angle + Math.PI / 6));
		ctx.closePath();
		ctx.fill();
		ctx.restore();
	};

	const drawCellGridLines = (ctx, width, height, numCols, numRows) => {
		ctx.save();
		ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
		ctx.lineWidth = 1;
		ctx.beginPath();
		for (let c = 0; c <= numCols; c++) {
			const x = Math.round((c / numCols) * width) + 0.5;
			ctx.moveTo(x, 0);
			ctx.lineTo(x, height);
		}
		for (let r = 0; r <= numRows; r++) {
			const y = Math.round((r / numRows) * height) + 0.5;
			ctx.moveTo(0, y);
			ctx.lineTo(width, y);
		}
		ctx.stroke();
		ctx.restore();
	};

	const drawAntennaOverlay = (ctx, width, height, grid) => {
		const { widthMeters, heightMeters, wires, planeCfg } = grid;
		if (!wires || !wires.length) return;

		const cfg = planeCfg || PLANE_CONFIGS.XY;
		const toPxU = (u) => ((u / widthMeters) + 0.5) * width;
		const toPxV = (v) => (0.5 - (v / heightMeters)) * height;

		ctx.save();
		ctx.lineCap = 'round';

		for (const w of wires) {
			const p = cfg.projectWire(w);
			const x1 = toPxU(p.u1), y1 = toPxV(p.v1);
			const x2 = toPxU(p.u2), y2 = toPxV(p.v2);
			const segPxLen = Math.hypot(x2 - x1, y2 - y1);

			if (segPxLen < 2) {
				// Wire runs perpendicular to the slice plane (e.g., Y-dipoles in X-Z plane) -> draw cross-section dot
				ctx.fillStyle = '#0f172a';
				ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
				ctx.lineWidth = 2.4;
				ctx.beginPath();
				ctx.arc(x1, y1, 5.2, 0, Math.PI * 2);
				ctx.fill();
				ctx.stroke();
			} else {
				ctx.save();
				if (p.offPlane) {
					ctx.setLineDash([5, 4]);
					ctx.globalAlpha = 0.82;
				}
				ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
				ctx.lineWidth = 5;
				ctx.beginPath();
				ctx.moveTo(x1, y1);
				ctx.lineTo(x2, y2);
				ctx.stroke();

				ctx.strokeStyle = '#0f172a';
				ctx.lineWidth = 2.4;
				ctx.beginPath();
				ctx.moveTo(x1, y1);
				ctx.lineTo(x2, y2);
				ctx.stroke();
				ctx.restore();
			}

			if (w.feedPoint && p.fu !== null && p.fv !== null) {
				const fx = toPxU(p.fu);
				const fy = toPxV(p.fv);
				ctx.fillStyle = '#10b981';
				ctx.strokeStyle = '#ffffff';
				ctx.lineWidth = 2;
				ctx.beginPath();
				ctx.arc(fx, fy, 4.5, 0, Math.PI * 2);
				ctx.fill();
				ctx.stroke();
			}
		}

		ctx.restore();
	};

	const renderCellHeatmap = (canvas, cellValues, grid, percentileThresholds, { showFieldMap = true, showGrid = false, showAntenna = true } = {}) => {
		const ctx = canvas.getContext('2d');
		const width = canvas.width;
		const height = canvas.height;
		const { numCols, numRows } = grid;

		ctx.setTransform(1, 0, 0, 1, 0, 0);

		if (!showFieldMap) {
			ctx.fillStyle = '#07111f';
			ctx.fillRect(0, 0, width, height);
			if (showAntenna) drawAntennaOverlay(ctx, width, height, grid);
			return;
		}

		// Fill directly via ImageData for fast crisp rendering at any resolution (even during animation)
		const imageData = ctx.createImageData(width, height);
		const data = imageData.data;

		// Precompute RGB per cell once (10,000 cells vs 490,000 pixels)
		const cellCount = numCols * numRows;
		const cellRGB = new Uint8Array(cellCount * 3);
		for (let i = 0; i < cellCount; i++) {
			const ratio = getPercentileBucketRatio(cellValues[i], percentileThresholds);
			const rgb = getColorForRatio(ratio);
			const o = i * 3;
			cellRGB[o] = rgb[0];
			cellRGB[o + 1] = rgb[1];
			cellRGB[o + 2] = rgb[2];
		}

		// Precompute pixel-to-cell lookup tables
		const colLut = new Int32Array(width);
		for (let px = 0; px < width; px++) {
			colLut[px] = Math.min(numCols - 1, Math.floor(((px + 0.5) / width) * numCols));
		}
		for (let py = 0; py < height; py++) {
			const row = Math.min(numRows - 1, Math.floor(((py + 0.5) / height) * numRows));
			const rowOffset = row * numCols;
			const pyOffset = py * width;
			for (let px = 0; px < width; px++) {
				const cOff = (rowOffset + colLut[px]) * 3;
				const pOff = (pyOffset + px) * 4;
				data[pOff] = cellRGB[cOff];
				data[pOff + 1] = cellRGB[cOff + 1];
				data[pOff + 2] = cellRGB[cOff + 2];
				data[pOff + 3] = 255;
			}
		}

		ctx.putImageData(imageData, 0, 0);
		if (showGrid) drawCellGridLines(ctx, width, height, numCols, numRows);
		if (showAntenna) drawAntennaOverlay(ctx, width, height, grid);
	};

	const renderNativeLineGraph = (canvas, model) => {
		const ctx = canvas.getContext('2d');
		const W = canvas.width;
		const H = canvas.height;
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, W, H);
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, W, H);

		const padL = 62;
		const padR = 20;
		const padT = 30;
		const padB = 38;
		const plotW = Math.max(10, W - padL - padR);
		const plotH = Math.max(10, H - padT - padB);

		const pts = model.points;
		if (!pts.length) return;

		let yMax = model.yMax;
		if (!Number.isFinite(yMax)) {
			yMax = 0;
			for (let i = 0; i < pts.length; i++) {
				if (pts[i].y > yMax) yMax = pts[i].y;
			}
			if (yMax <= 0) yMax = 1;
			else yMax *= 1.05;
		}
		const yMin = 0;

		// Subtle horizontal grid & Y-axis labels
		ctx.font = '11px "JetBrains Mono", monospace';
		ctx.textAlign = 'right';
		ctx.textBaseline = 'middle';
		const yTicks = 4;
		for (let i = 0; i <= yTicks; i++) {
			const frac = i / yTicks;
			const y = padT + plotH * (1 - frac);
			const val = yMin + (yMax - yMin) * frac;

			ctx.strokeStyle = i === 0 ? '#cbd5e1' : '#f1f5f9';
			ctx.lineWidth = 1;
			ctx.beginPath();
			ctx.moveTo(padL, Math.round(y) + 0.5);
			ctx.lineTo(padL + plotW, Math.round(y) + 0.5);
			ctx.stroke();

			ctx.fillStyle = '#64748b';
			const label = model.isPercentiles ? `${Math.round(val)}%` : formatCompact(val);
			ctx.fillText(label, padL - 8, y);
		}

		// Vertical grid & X-axis labels
		ctx.textAlign = 'center';
		ctx.textBaseline = 'top';
		const xTicks = 5;
		for (let i = 0; i <= xTicks; i++) {
			const frac = i / xTicks;
			const x = padL + plotW * frac;

			ctx.strokeStyle = i === 0 ? '#cbd5e1' : '#f1f5f9';
			ctx.lineWidth = 1;
			ctx.beginPath();
			ctx.moveTo(Math.round(x) + 0.5, padT);
			ctx.lineTo(Math.round(x) + 0.5, padT + plotH);
			ctx.stroke();

			ctx.fillStyle = '#64748b';
			ctx.fillText(`${Math.round(frac * 100)}%`, x, padT + plotH + 6);
		}

		// Plot area fill + indigo curve
		ctx.save();
		ctx.beginPath();
		for (let i = 0; i < pts.length; i++) {
			const x = padL + (pts[i].x / 100) * plotW;
			const y = padT + plotH * (1 - Math.min(1, Math.max(0, (pts[i].y - yMin) / (yMax - yMin))));
			if (i === 0) ctx.moveTo(x, y);
			else ctx.lineTo(x, y);
		}
		ctx.strokeStyle = '#4f46e5';
		ctx.lineWidth = 2;
		ctx.stroke();

		ctx.lineTo(padL + plotW, padT + plotH);
		ctx.lineTo(padL, padT + plotH);
		ctx.closePath();
		ctx.fillStyle = 'rgba(99, 102, 241, 0.10)';
		ctx.fill();
		ctx.restore();

		// Plot border
		ctx.strokeStyle = '#cbd5e1';
		ctx.lineWidth = 1;
		ctx.strokeRect(padL + 0.5, padT + 0.5, plotW - 1, plotH - 1);

		// Title & X-axis caption
		ctx.font = '600 12px "Inter", sans-serif';
		ctx.fillStyle = '#1e293b';
		ctx.textAlign = 'center';
		ctx.textBaseline = 'top';
		ctx.fillText(model.title, padL + plotW / 2, 8);

		ctx.font = '500 11px "Inter", sans-serif';
		ctx.fillStyle = '#64748b';
		ctx.fillText(model.xAxisTitle, padL + plotW / 2, H - 15);
	};

	const createEmFieldPlotController = (dom) => {
		const state = {
			jobId: 0,
			isComputing: false,
			grid: null, // { numCols, numRows, widthMeters, heightMeters, wavelength, wires, primaryValues, exReal, exImag, eyReal, eyImag, minVal, maxVal, percentileThresholds }
			phaseDegrees: 0,
			isAnimating: false,
			animIntervalId: null,
			secondaryValues: null,
			hoverPrimary: { active: false, px: 0, py: 0 },
			hoverSecondary: { active: false, px: 0, py: 0 },
			renderSettings: {
				showFieldMap: true,
				showArrows: true,
				showAntenna: true,
				showGrid: false,
				spacingPx: 70,
				minLengthPx: 10,
				maxLengthPx: 70,
			},
			lineSettings: {
				showLineGraph: false,
				orientation: 'horizontal',
				offsetPercent: 50,
				capPercentile: 100,
				plotLocalPercentiles: false,
			},
		};

		const stopAnimation = () => {
			if (state.animIntervalId !== null) {
				clearInterval(state.animIntervalId);
				state.animIntervalId = null;
			}
			state.isAnimating = false;
			if (dom.animateBtn) {
				dom.animateBtn.textContent = 'Start animation';
				dom.animateBtn.classList.remove('is-running');
			}
		};

		const cancelPendingCompute = () => {
			state.jobId++;
			state.isComputing = false;
			if (dom.progressWrap) dom.progressWrap.classList.add('hidden');
		};

		const getCellIndexFromPixel = (canvas, px, py) => {
			const g = state.grid;
			const col = Math.min(g.numCols - 1, Math.max(0, Math.floor(((px + 0.5) / canvas.width) * g.numCols)));
			const row = Math.min(g.numRows - 1, Math.max(0, Math.floor(((py + 0.5) / canvas.height) * g.numRows)));
			return { row, col, idx: row * g.numCols + col };
		};

		const getCanvasPixelFromEvent = (canvas, event) => {
			if (!canvas || !event) return null;
			const rect = canvas.getBoundingClientRect();
			if (!(rect.width > 0) || !(rect.height > 0)) return null;
			const px = ((event.clientX - rect.left) / rect.width) * canvas.width;
			const py = ((event.clientY - rect.top) / rect.height) * canvas.height;
			if (!Number.isFinite(px) || !Number.isFinite(py)) return null;
			return {
				px: Math.min(Math.max(Math.floor(px), 0), canvas.width - 1),
				py: Math.min(Math.max(Math.floor(py), 0), canvas.height - 1),
			};
		};

		const computeSecondaryCellValues = (phaseDegrees) => {
			const g = state.grid;
			const count = g.euReal.length;
			const values = new Float32Array(count);
			const rad = normalizePhase(phaseDegrees) * Math.PI / 180;
			const cosP = Math.cos(rad);
			const sinP = Math.sin(rad);

			for (let i = 0; i < count; i++) {
				const eu = getPhaseProjection(g.euReal[i], g.euImag[i], cosP, sinP);
				const ev = getPhaseProjection(g.evReal[i], g.evImag[i], cosP, sinP);
				const ew = getPhaseProjection(g.ewReal[i], g.ewImag[i], cosP, sinP);
				values[i] = Math.sqrt(eu * eu + ev * ev + ew * ew);
			}
			return values;
		};

		const drawSecondaryArrows = () => {
			const rs = state.renderSettings;
			if (!rs.showArrows || !state.grid || !state.secondaryValues) return;

			const canvas = dom.secondaryCanvas;
			const ctx = canvas.getContext('2d');
			const width = canvas.width;
			const height = canvas.height;
			const g = state.grid;
			const rad = normalizePhase(state.phaseDegrees) * Math.PI / 180;
			const cosP = Math.cos(rad);
			const sinP = Math.sin(rad);
			const spacing = rs.spacingPx;
			const lenSpan = rs.maxLengthPx - rs.minLengthPx;

			for (let cy = spacing / 2; cy < height; cy += spacing) {
				for (let cx = spacing / 2; cx < width; cx += spacing) {
					const { idx } = getCellIndexFromPixel(canvas, cx, cy);
					const ratio = getPercentileBucketRatio(state.secondaryValues[idx], g.percentileThresholds);
					const arrowLen = rs.minLengthPx + ratio * lenSpan;
					if (arrowLen <= 0) continue;

					const eu = getPhaseProjection(g.euReal[idx], g.euImag[idx], cosP, sinP);
					const ev = getPhaseProjection(g.evReal[idx], g.evImag[idx], cosP, sinP);
					const totalMag = state.secondaryValues[idx];
					const inPlaneMag = Math.hypot(eu, ev);
					// Skip arrows when the field is effectively out-of-plane (avoids normalizing float64 cancellation noise)
					if (inPlaneMag <= Math.max(1e-12, 1e-4 * totalMag)) continue;

					const strokeStyle = getArrowStrokeStyle(ratio, { showFieldMap: rs.showFieldMap });
					drawCenteredArrow(ctx, cx, cy, eu, ev, arrowLen, { strokeStyle, lineWidth: 2 });
				}
			}
		};

		const renderSecondaryOverlay = () => {
			const overlay = dom.secondaryOverlayCanvas;
			const g = state.grid;
			if (!overlay || !g) return;
			const ctx = overlay.getContext('2d');
			ctx.clearRect(0, 0, overlay.width, overlay.height);
			const cfg = g.planeCfg;

			// If line profile is visible, draw a subtle dashed slice line on the overlay
			if (state.lineSettings.showLineGraph) {
				ctx.save();
				ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
				ctx.lineWidth = 2;
				ctx.setLineDash([6, 5]);
				ctx.beginPath();
				if (state.lineSettings.orientation === 'vertical') {
					const x = (state.lineSettings.offsetPercent / 100) * overlay.width;
					ctx.moveTo(x, 0);
					ctx.lineTo(x, overlay.height);
				} else {
					const y = (state.lineSettings.offsetPercent / 100) * overlay.height;
					ctx.moveTo(0, y);
					ctx.lineTo(overlay.width, y);
				}
				ctx.stroke();
				ctx.restore();
			}

			const hp = state.hoverSecondary;
			if (!hp.active) {
				if (dom.secondaryHoverLabel) {
					dom.secondaryHoverLabel.textContent = `Hover over the lower heatmap to inspect phase-resolved ${cfg.euLabel}, ${cfg.evLabel}, and vector direction at ${normalizePhase(state.phaseDegrees)}°.`;
				}
				return;
			}

			const { row, col, idx } = getCellIndexFromPixel(overlay, hp.px, hp.py);
			const rad = normalizePhase(state.phaseDegrees) * Math.PI / 180;
			const cosP = Math.cos(rad);
			const sinP = Math.sin(rad);
			const eu = getPhaseProjection(g.euReal[idx], g.euImag[idx], cosP, sinP);
			const ev = getPhaseProjection(g.evReal[idx], g.evImag[idx], cosP, sinP);
			const ew = getPhaseProjection(g.ewReal[idx], g.ewImag[idx], cosP, sinP);
			const inPlaneMag = Math.hypot(eu, ev);
			const mag = Math.sqrt(eu * eu + ev * ev + ew * ew);
			const ratio = getPercentileBucketRatio(mag, g.percentileThresholds);
			const strokeStyle = getArrowStrokeStyle(ratio, {
				showFieldMap: state.renderSettings.showFieldMap,
				isHover: true,
			});

			const hasInPlaneVector = inPlaneMag > Math.max(1e-12, 1e-4 * mag);
			if (hasInPlaneVector) {
				drawCenteredArrow(ctx, hp.px + 0.5, hp.py + 0.5, eu, ev, HOVER_ARROW_LENGTH_PX, {
					strokeStyle,
					lineWidth: 3,
				});
			}

			if (dom.secondaryHoverLabel) {
				const uLambda = (((col + 0.5) / g.numCols) - 0.5) * (g.widthMeters / g.wavelength);
				const vLambda = (0.5 - ((row + 0.5) / g.numRows)) * (g.heightMeters / g.wavelength);
				const ang = hasInPlaneVector ? `${normalizePhase(Math.atan2(ev, eu) * 180 / Math.PI).toFixed(1)}°` : 'out-of-plane';
				const ewPart = Math.abs(ew) > 1e-6 * Math.max(mag, 1e-12) ? `, ${cfg.ewLabel} = ${formatCompact(ew)}` : '';
				dom.secondaryHoverLabel.textContent =
					`Phase ${normalizePhase(state.phaseDegrees)}° @ (${cfg.uAxis}=${uLambda.toFixed(2)}λ, ${cfg.vAxis}=${vLambda.toFixed(2)}λ): ${cfg.euLabel} = ${formatCompact(eu)}, ${cfg.evLabel} = ${formatCompact(ev)}${ewPart}, |E| = ${formatCompact(mag)} V/m, angle = ${ang}`;
			}
		};

		const renderLineProfile = () => {
			const ls = state.lineSettings;
			if (!dom.lineGraphContent || !dom.lineGraphCanvas || !state.grid || !state.secondaryValues) return;

			dom.lineGraphContent.classList.toggle('hidden', !ls.showLineGraph);
			if (dom.lineCapInput) dom.lineCapInput.disabled = ls.plotLocalPercentiles;
			if (!ls.showLineGraph) return;

			const g = state.grid;
			const isHoriz = ls.orientation !== 'vertical';
			const fixedDim = isHoriz ? g.numRows : g.numCols;
			const sampleCount = isHoriz ? g.numCols : g.numRows;
			const fixedIdx = Math.round((ls.offsetPercent / 100) * Math.max(0, fixedDim - 1));

			const raw = new Float32Array(sampleCount);
			for (let s = 0; s < sampleCount; s++) {
				const col = isHoriz ? s : fixedIdx;
				const row = isHoriz ? fixedIdx : s;
				raw[s] = state.secondaryValues[row * g.numCols + col];
			}

			const sorted = Float32Array.from(raw);
			sorted.sort();

			let plotted;
			let modeDesc;
			let yMax;
			if (ls.plotLocalPercentiles) {
				const localThresh = buildPercentileThresholds(raw, LINE_GRAPH_PERCENTILE_STEP);
				plotted = Array.from(raw, (v) => Math.round(getPercentileBucketRatio(v, localThresh) * 100));
				modeDesc = 'plotting local line percentiles';
				yMax = 100;
			} else {
				const capVal = ls.capPercentile < 100 ? getPercentileValueFromSorted(sorted, ls.capPercentile) : null;
				plotted = Array.from(raw, (v) => (capVal === null ? v : Math.min(v, capVal)));
				modeDesc = capVal === null
					? 'uncapped |Re(E)| (V/m)'
					: `capped at ${ls.capPercentile}th line percentile (${formatCompact(capVal)} V/m)`;
				yMax = undefined;
			}

			const points = plotted.map((y, idx) => ({
				x: sampleCount <= 1 ? 0 : (idx / (sampleCount - 1)) * 100,
				y,
			}));

			const sliceDesc = isHoriz
				? `horizontal slice at ${ls.offsetPercent.toFixed(1)}% from top`
				: `vertical slice at ${ls.offsetPercent.toFixed(1)}% from left`;

			const model = {
				points,
				title: ls.plotLocalPercentiles
					? `Local percentile along ${sliceDesc}`
					: `Instantaneous |Re(E)| along ${sliceDesc}`,
				xAxisTitle: isHoriz ? 'Position from left (%)' : 'Position from top (%)',
				yMax,
				isPercentiles: ls.plotLocalPercentiles,
			};

			renderNativeLineGraph(dom.lineGraphCanvas, model);
			if (dom.lineStatusLabel) {
				dom.lineStatusLabel.textContent = `${sliceDesc}, phase ${normalizePhase(state.phaseDegrees)}°, ${modeDesc}.`;
			}
		};

		const renderPrimary = () => {
			const g = state.grid;
			if (!g || !dom.primaryCanvas) return;
			renderCellHeatmap(dom.primaryCanvas, g.primaryValues, g, g.percentileThresholds, {
				showFieldMap: true,
				showGrid: state.renderSettings.showGrid,
				showAntenna: state.renderSettings.showAntenna,
			});
			if (dom.primarySummary) {
				const wLam = (g.widthMeters / g.wavelength).toFixed(2).replace(/\.?0+$/, '');
				const hLam = (g.heightMeters / g.wavelength).toFixed(2).replace(/\.?0+$/, '');
				dom.primarySummary.textContent =
					`${g.numCols} × ${g.numRows} cells over ${wLam}λ × ${hLam}λ (${g.planeCfg.label}, ${g.planeCfg.fixedCoord}) · color = |E| with 5% percentile buckets.`;
			}
			if (dom.legendMinLabel) dom.legendMinLabel.textContent = `${formatCompact(g.minVal)} V/m`;
			if (dom.legendMaxLabel) dom.legendMaxLabel.textContent = `${formatCompact(g.maxVal)} V/m`;
		};

		const renderSecondaryAtCurrentPhase = () => {
			const g = state.grid;
			if (!g || !dom.secondaryCanvas) return;

			state.secondaryValues = computeSecondaryCellValues(state.phaseDegrees);
			renderCellHeatmap(dom.secondaryCanvas, state.secondaryValues, g, g.percentileThresholds, {
				showFieldMap: state.renderSettings.showFieldMap,
				showGrid: state.renderSettings.showGrid,
				showAntenna: state.renderSettings.showAntenna,
			});
			drawSecondaryArrows();
			renderSecondaryOverlay();
			renderLineProfile();

			const pNorm = normalizePhase(state.phaseDegrees);
			if (dom.phaseLabel) dom.phaseLabel.textContent = `Phase ${pNorm}°`;
			if (dom.secondarySummary) {
				dom.secondarySummary.textContent =
					`${g.numCols} × ${g.numRows} cells · phase ${pNorm}° · reuses the 5% percentile color buckets from the upper |E| heatmap.`;
			}
		};

		const startAnimation = () => {
			if (state.isAnimating || !state.grid) return;
			state.isAnimating = true;
			if (dom.animateBtn) {
				dom.animateBtn.textContent = 'Stop animation';
				dom.animateBtn.classList.add('is-running');
			}
			state.animIntervalId = setInterval(() => {
				state.phaseDegrees = normalizePhase(state.phaseDegrees + ANIMATION_STEP_DEGREES);
				renderSecondaryAtCurrentPhase();
			}, ANIMATION_INTERVAL_MS);
		};

		const stepPhase = (delta = MANUAL_STEP_DEGREES) => {
			if (!state.grid) return;
			if (state.isAnimating) stopAnimation();
			state.phaseDegrees = normalizePhase(state.phaseDegrees + delta);
			renderSecondaryAtCurrentPhase();
		};

		const syncRenderSettingsFromDom = () => {
			const spacing = Number(dom.arrowSpacingInput?.value);
			const minLen = Number(dom.arrowMinInput?.value);
			const maxLen = Number(dom.arrowMaxInput?.value);

			state.renderSettings.showFieldMap = dom.showMapCheckbox ? dom.showMapCheckbox.checked : true;
			state.renderSettings.showArrows = dom.showArrowsCheckbox ? dom.showArrowsCheckbox.checked : true;
			state.renderSettings.showAntenna = dom.showAntennaCheckbox ? dom.showAntennaCheckbox.checked : true;
			state.renderSettings.showGrid = dom.showGridCheckbox ? dom.showGridCheckbox.checked : false;
			state.renderSettings.spacingPx = Number.isFinite(spacing) ? Math.max(8, Math.round(spacing)) : 70;
			state.renderSettings.minLengthPx = Number.isFinite(minLen) ? Math.max(0, Math.round(minLen)) : 10;
			state.renderSettings.maxLengthPx = Number.isFinite(maxLen)
				? Math.max(state.renderSettings.minLengthPx, Math.round(maxLen))
				: Math.max(state.renderSettings.minLengthPx, 70);

			if (state.grid) {
				renderPrimary();
				renderSecondaryAtCurrentPhase();
			}
		};

		const syncLineSettingsFromDom = () => {
			const offset = Number(dom.lineOffsetInput?.value);
			const cap = Number(dom.lineCapInput?.value);
			state.lineSettings.showLineGraph = dom.lineToggleCheckbox ? dom.lineToggleCheckbox.checked : false;
			state.lineSettings.orientation = dom.lineOrientationSelect?.value === 'vertical' ? 'vertical' : 'horizontal';
			state.lineSettings.offsetPercent = Number.isFinite(offset) ? Math.min(100, Math.max(0, offset)) : 50;
			state.lineSettings.capPercentile = Number.isFinite(cap) ? Math.min(100, Math.max(0, Math.round(cap))) : 100;
			state.lineSettings.plotLocalPercentiles = dom.linePercentilesCheckbox ? dom.linePercentilesCheckbox.checked : false;

			if (state.grid) {
				renderSecondaryOverlay();
				renderLineProfile();
			}
		};

		const computeAndRender = ({ wireService, simService, widthMeters, heightMeters, numCols, numRows, plane = 'XY', onDone } = {}) => {
			stopAnimation();
			cancelPendingCompute();

			const myJobId = ++state.jobId;
			state.isComputing = true;

			const planeCfg = getPlaneConfig(plane);
			const solved = extractSolvedSegments(wireService, simService);
			const { width: canvasW, height: canvasH } = computeCanvasDimensions(widthMeters, heightMeters);

			dom.primaryCanvas.width = canvasW;
			dom.primaryCanvas.height = canvasH;
			dom.secondaryCanvas.width = canvasW;
			dom.secondaryCanvas.height = canvasH;
			dom.secondaryOverlayCanvas.width = canvasW;
			dom.secondaryOverlayCanvas.height = canvasH;

			if (dom.secondaryCanvasStack) {
				dom.secondaryCanvasStack.style.aspectRatio = `${canvasW} / ${canvasH}`;
				dom.secondaryCanvasStack.style.maxWidth = `${canvasW}px`;
			}
			if (dom.primaryCanvas) {
				dom.primaryCanvas.style.maxWidth = `${canvasW}px`;
			}

			const cellCount = numCols * numRows;
			const primaryValues = new Float32Array(cellCount);
			const euReal = new Float32Array(cellCount);
			const euImag = new Float32Array(cellCount);
			const evReal = new Float32Array(cellCount);
			const evImag = new Float32Array(cellCount);
			const ewReal = new Float32Array(cellCount);
			const ewImag = new Float32Array(cellCount);

			let minVal = Infinity;
			let maxVal = -Infinity;
			let currentRow = 0;

			// Target ~25ms chunks per tick so the browser stays smooth even on dense grids / long antennas
			const tStart = performance.now();
			const rowsPerChunk = Math.max(1, Math.min(numRows, Math.floor(80000 / Math.max(1, numCols * solved.segments.length))));

			if (dom.progressWrap) dom.progressWrap.classList.remove('hidden');
			if (dom.progressFill) dom.progressFill.style.width = '0%';
			if (dom.progressStatus) dom.progressStatus.textContent = `Computing E-field on ${numCols} × ${numRows} grid (${planeCfg.label})...`;

			const processChunk = () => {
				if (myJobId !== state.jobId) return;

				const endRow = Math.min(numRows, currentRow + rowsPerChunk);
				for (let r = currentRow; r < endRow; r++) {
					const vCoord = (0.5 - ((r + 0.5) / numRows)) * heightMeters;
					const rowOffset = r * numCols;
					for (let c = 0; c < numCols; c++) {
						const uCoord = (((c + 0.5) / numCols) - 0.5) * widthMeters;
						const f = evaluateCellEField(uCoord, vCoord, solved, simService, planeCfg.key);
						const pf = planeCfg.pickField(f);
						const idx = rowOffset + c;
						primaryValues[idx] = f.complexMag;
						euReal[idx] = pf.euR;
						euImag[idx] = pf.euI;
						evReal[idx] = pf.evR;
						evImag[idx] = pf.evI;
						ewReal[idx] = pf.ewR;
						ewImag[idx] = pf.ewI;
						if (f.complexMag < minVal) minVal = f.complexMag;
						if (f.complexMag > maxVal) maxVal = f.complexMag;
					}
				}

				currentRow = endRow;
				const pct = Math.round((currentRow / numRows) * 100);
				if (dom.progressFill) dom.progressFill.style.width = `${pct}%`;
				if (dom.progressStatus) {
					dom.progressStatus.textContent = `Sampling E-field grid (${planeCfg.label}): ${currentRow} / ${numRows} rows (${pct}%)`;
				}

				if (currentRow < numRows) {
					setTimeout(processChunk, 0);
					return;
				}

				// Finished all rows
				state.isComputing = false;
				if (dom.progressWrap) dom.progressWrap.classList.add('hidden');

				const percentileThresholds = buildPercentileThresholds(primaryValues, PERCENTILE_BUCKET_STEP);
				state.grid = {
					planeCfg,
					numCols,
					numRows,
					widthMeters,
					heightMeters,
					wavelength: solved.wavelength,
					wires: solved.wires,
					primaryValues,
					euReal,
					euImag,
					evReal,
					evImag,
					ewReal,
					ewImag,
					minVal,
					maxVal,
					percentileThresholds,
					elapsedMs: Math.max(1, Math.round(performance.now() - tStart)),
				};
				state.phaseDegrees = 0;
				state.hoverSecondary.active = false;

				// Update axis range labels
				const halfU = (widthMeters / solved.wavelength) / 2;
				const halfV = (heightMeters / solved.wavelength) / 2;
				const axisText = `${planeCfg.uAxis}: −${halfU.toFixed(2).replace(/\.?0+$/, '')}λ to +${halfU.toFixed(2).replace(/\.?0+$/, '')}λ  ·  ${planeCfg.vAxis}: −${halfV.toFixed(2).replace(/\.?0+$/, '')}λ to +${halfV.toFixed(2).replace(/\.?0+$/, '')}λ  (${planeCfg.fixedCoord})`;
				if (dom.primaryAxisLabel) dom.primaryAxisLabel.textContent = axisText;
				if (dom.secondaryAxisLabel) dom.secondaryAxisLabel.textContent = axisText;

				renderPrimary();
				renderSecondaryAtCurrentPhase();

				if (typeof onDone === 'function') {
					onDone(state.grid);
				}
			};

			setTimeout(processChunk, 0);
		};

		// Wire DOM controls
		if (dom.animateBtn) {
			dom.animateBtn.addEventListener('click', () => {
				if (state.isAnimating) stopAnimation();
				else startAnimation();
			});
		}
		if (dom.stepBtn) {
			dom.stepBtn.addEventListener('click', () => stepPhase(MANUAL_STEP_DEGREES));
		}
		for (const el of [dom.showMapCheckbox, dom.showArrowsCheckbox, dom.showAntennaCheckbox, dom.showGridCheckbox, dom.arrowSpacingInput, dom.arrowMinInput, dom.arrowMaxInput]) {
			if (el) el.addEventListener('change', syncRenderSettingsFromDom);
		}
		for (const el of [dom.lineToggleCheckbox, dom.lineOrientationSelect, dom.lineOffsetInput, dom.lineCapInput, dom.linePercentilesCheckbox]) {
			if (el) el.addEventListener('change', syncLineSettingsFromDom);
		}
		if (dom.secondaryCanvas) {
			dom.secondaryCanvas.addEventListener('mousemove', (e) => {
				if (!state.grid) return;
				const coords = getCanvasPixelFromEvent(dom.secondaryCanvas, e);
				if (!coords) return;
				state.hoverSecondary = { active: true, px: coords.px, py: coords.py };
				renderSecondaryOverlay();
			});
			dom.secondaryCanvas.addEventListener('mouseleave', () => {
				state.hoverSecondary.active = false;
				renderSecondaryOverlay();
			});
		}
		if (dom.primaryCanvas && dom.primaryHoverLabel) {
			dom.primaryCanvas.addEventListener('mousemove', (e) => {
				if (!state.grid) return;
				const coords = getCanvasPixelFromEvent(dom.primaryCanvas, e);
				if (!coords) return;
				const g = state.grid;
				const cfg = g.planeCfg;
				const { row, col, idx } = getCellIndexFromPixel(dom.primaryCanvas, coords.px, coords.py);
				const uLam = (((col + 0.5) / g.numCols) - 0.5) * (g.widthMeters / g.wavelength);
				const vLam = (0.5 - ((row + 0.5) / g.numRows)) * (g.heightMeters / g.wavelength);
				dom.primaryHoverLabel.textContent =
					`Hover @ (${cfg.uAxis}=${uLam.toFixed(2)}λ, ${cfg.vAxis}=${vLam.toFixed(2)}λ): |E| = ${formatCompact(g.primaryValues[idx])} V/m`;
			});
			dom.primaryCanvas.addEventListener('mouseleave', () => {
				dom.primaryHoverLabel.textContent = 'Hover over the heatmap to inspect |E| at any cell center.';
			});
		}

		return {
			computeAndRender,
			stopAnimation,
			cancelPendingCompute,
			stepPhase,
			getState: () => state,
		};
	};

	globalThis.EmFieldPlotRenderer = {
		create: createEmFieldPlotController,
		// Exported helpers for testing/verification
		buildPercentileThresholds,
		getPercentileBucketRatio,
		evaluateCellEField,
		extractSolvedSegments,
		computeCanvasDimensions,
	};
})();
