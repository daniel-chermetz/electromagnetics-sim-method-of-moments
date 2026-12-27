EmWireService = function() {

const pow = Math.pow;
const abs = Math.abs;
const sqrt = Math.sqrt;

const PI = Math.PI;
const cos = Math.cos;
const sin = Math.sin;

this.radius; // radius away from the center of the wire, where the influence of the current is computed
this.radiusSquared;
this.radiusFactor = 0.001;

this.totalNumSegments = 0;

this.nextId = -1;
this.getNextIdForANewWire = () => {
	return ++this.nextId;
}

// wire addition/delete separate to a different service
this.wireDataById = {};

this.addWireByStartAndEndPoints = (x1, y1, z1, x2, y2, z2) => {
	const id = this.getNextIdForANewWire();

	this.wireDataById[id] = {
		id: id,
		x1: x1,
		y1: y1,
		z1: z1,
		x2: x2,
		y2: y2,
		z2: z2,
	};

	const wireObj = this.setWireParams(id, {});
	this.totalNumSegments += wireObj.numSegments;

	return id;
};

// wish you had angles as first param
this.addWireByPolarCoords = (x1, y1, wireLengthInWavelengths, azimuthAngleDeg) => {
	const id = this.getNextIdForANewWire();

	const wireLength = wireLengthInWavelengths * simService.wavelength;
	const azimuthAngleRad = azimuthAngleDeg / 180 * PI;

	this.wireDataById[id] = {
		id: id,
		x1: x1,
		y1: y1,
		z1: 0,
		x2: x1 + wireLength * cos(azimuthAngleRad),
		y2: y1 + wireLength * sin(azimuthAngleRad),
		z2: 0,
	};

	const wireObj = this.setWireParams(id, {});
	this.totalNumSegments += wireObj.numSegments;

	return id;
};

// wish you had angles as first param
this.getCartesianCoordsFromSpherical = (wireLengthInWavelengths, azimuthAngleDeg, elevationAngleDeg) => {
	const z2 = wireLengthInWavelengths * simService.wavelength * cos(elevationAngleDeg / 180 * PI);
	const xyWireProjectionLength = wireLengthInWavelengths * simService.wavelength * sin(elevationAngleDeg / 180 * PI);
	const y2 = xyWireProjectionLength * sin(azimuthAngleDeg / 180 * PI);
	const x2 = xyWireProjectionLength * cos(azimuthAngleDeg / 180 * PI);
	return [x2, y2, z2];
}

// wish you had angles as first param
this.addWireBySphericalCoords = (x1, y1, z1, wireLengthInWavelengths, azimuthAngleDeg, elevationAngleDeg) => {
	const id = this.getNextIdForANewWire();

	const sphericalCoordValues = this.getCartesianCoordsFromSpherical(wireLengthInWavelengths, azimuthAngleDeg, elevationAngleDeg);

	this.wireDataById[id] = {
		id: id,
		x1: x1,
		y1: y1,
		z1: z1,
		x2: x1 + sphericalCoordValues[0],
		y2: y1 + sphericalCoordValues[1],
		z2: z1 + sphericalCoordValues[2],
	};

	const wireObj = this.setWireParams(id, {});
	this.totalNumSegments += wireObj.numSegments;

	return id;
};

this.getWireLength = (wireId) => {
	const wireObj = this.wireDataById[wireId];
	return sqrt(pow(wireObj.x2 - wireObj.x1, 2) + pow(wireObj.y2 - wireObj.y1, 2) + pow(wireObj.z2 - wireObj.z1, 2));
}

this.getWireLengthInWavelengths = (wireId) => {
	const wireObj = this.wireDataById[wireId];
	return sqrt(pow(wireObj.x2 - wireObj.x1, 2) + pow(wireObj.y2 - wireObj.y1, 2) + pow(wireObj.z2 - wireObj.z1, 2)) / simService.wavelength;
}

this.setExitationOnWireObject = (wireId, excitationProps) => {	
	const wireObj = this.wireDataById[wireId];
	wireObj.excitation = {
		segmentIndex: 0,
		voltage: excitationProps.voltage,
		phase: excitationProps.phase,
		excitationLocationAsSegmentIndex: excitationProps.excitationLocationAsSegmentIndex,
		excitationLocationAsPercentageOfLengthBetweenWireEnds: excitationProps.excitationLocationAsPercentageOfLengthBetweenWireEnds,
		excitationLocation: excitationProps.excitationLocation,
		realVoltagePhasor: excitationProps.voltage * cos(excitationProps.phase * PI / 180),
		imagVoltagePhasor: excitationProps.voltage * sin(excitationProps.phase * PI / 180),
	}

	this.updateWiresOnExcitationOrLoadChange(wireId);

	this._setExcitationOnWireObject(wireObj, wireObj.excitation);
	if (wireObj.load) {
		this._setLoadOnWireObject(wireObj, wireObj.load)
	}
}

this._setExcitationOnWireObject = (wireObj, excitationProps) => {
	if (excitationProps.excitationLocation === 'CENTER') {
		wireObj.excitation.segmentIndex = (wireObj.numSegments - 1) / 2;
	} else if (excitationProps.excitationLocation === 'START') {
		wireObj.excitation.segmentIndex = 0;
	} else if (excitationProps.excitationLocation === 'END') {
		wireObj.excitation.segmentIndex = wireObj.numSegments - 1;
	} else if (excitationProps.excitationLocation === 'PERCENTAGE_OF_WIRE_LENGTH_BETWEEN_WIRE_ENDS') {
		wireObj.excitation.segmentIndex = Math.round(wireObj.numSegments * excitationProps.excitationLocationAsPercentageOfLengthBetweenWireEnds / 100) - 1;
	} else if (excitationProps.excitationLocation === 'SEGMENT_INDEX') {
		wireObj.excitation.segmentIndex = excitationProps.excitationLocationAsSegmentIndex - 1;	
	}

	if (wireObj.excitation.segmentIndex < 0) {
		wireObj.excitation.segmentIndex = 0;
	}
	if (wireObj.excitation.segmentIndex >= wireObj.numSegments) {
		wireObj.excitation.segmentIndex = wireObj.numSegments - 1;
	}
}

this.deleteExitationOnWireObject = (wireId) => {	
	const wireObj = this.wireDataById[wireId];
	delete wireObj.excitation;

	this.updateWiresOnExcitationOrLoadChange(wireId);
	if (wireObj.load) {
		this._setLoadOnWireObject(wireObj, wireObj.load)
	}
}

this.setLoadOnWireObject = (wireId, loadProps) => {	
	const wireObj = this.wireDataById[wireId];

	wireObj.load = {
		segmentIndex: 0,
		loadResistance: loadProps.loadResistance,
		loadReactance: loadProps.loadReactance,
		loadPlacement: loadProps.loadPlacement,
		loadPlacementAsPercentageOfLengthBetweenWireEnds: loadProps.loadPlacementAsPercentageOfLengthBetweenWireEnds,
		loadPlacementLocationAsSegmentIndex: loadProps.loadPlacementLocationAsSegmentIndex,
	}

	this.updateWiresOnExcitationOrLoadChange(wireId);

	this._setLoadOnWireObject(wireObj, wireObj.load);
	if (wireObj.excitation) {
		this._setExcitationOnWireObject(wireObj, wireObj.excitation)
	}	
}

this._setLoadOnWireObject = (wireObj, loadProps) => {
	if (loadProps.loadPlacement === 'CENTER') {
		wireObj.load.segmentIndex = (wireObj.numSegments - 1) / 2;
	} else if (loadProps.loadPlacement === 'START') {
		wireObj.load.segmentIndex = 0;
	} else if (loadProps.loadPlacement === 'END') {
		wireObj.load.segmentIndex = wireObj.numSegments - 1;
	} else if (loadProps.loadPlacement === 'PERCENTAGE_OF_WIRE_LENGTH_BETWEEN_WIRE_ENDS') {
		wireObj.load.segmentIndex = Math.round(wireObj.numSegments * loadProps.loadPlacementAsPercentageOfLengthBetweenWireEnds / 100) - 1;
	} else if (loadProps.loadPlacement === 'SEGMENT_INDEX') {
		wireObj.load.segmentIndex = loadProps.loadPlacementLocationAsSegmentIndex - 1;	
	}

	if (wireObj.load.segmentIndex < 0) {
		wireObj.load.segmentIndex = 0;
	}
	if (wireObj.load.segmentIndex >= wireObj.numSegments) {
		wireObj.load.segmentIndex = wireObj.numSegments - 1;
	}
}

this.deleteLoadOnWireObject = (wireId) => {	
	const wireObj = this.wireDataById[wireId];
	delete wireObj.load;

	this.updateWiresOnExcitationOrLoadChange(wireId);
	if (wireObj.excitation) {
		this._setExcitationOnWireObject(wireObj, wireObj.excitation);
	}
}

this.deleteWireById = (wireId) => {
	wireId = parseInt(wireId);
	const wireObj = this.wireDataById[wireId];
	const numSegmentsToDelete = wireObj.numSegments;
	this.totalNumSegments -= numSegmentsToDelete;
	for (currentWireId in this.wireDataById) {
		currentWireId = parseInt(currentWireId);
		if (currentWireId > wireId) {
			this.wireDataById[currentWireId].totalPrecedingSegments -= numSegmentsToDelete;
		}
	}
	delete this.wireDataById[wireId];
}

// need to simply call this on update, and on load example
this.setWireParams = (wireId, manuallySetWireProps) => {
	const wireObj = this.wireDataById[wireId];

	const wireLength = this.getWireLength(wireId);
	wireObj.wireLength = wireLength;

	const wireLengthInWavelengths = this.getWireLengthInWavelengths(wireId);
	wireObj.wireLengthInWavelengths = wireLengthInWavelengths;

	let segmentsPerWavelength = 100;
	if (wireObj.excitation || wireObj.load) {
		segmentsPerWavelength = 150;
	}
	if (wireObj.excitation && wireObj.load) {
		segmentsPerWavelength = 200;
	}

	let numSegments = manuallySetWireProps.numSegments || 47;
	if (!manuallySetWireProps.numSegments) {
		if (wireLengthInWavelengths >= 0.5) {
			numSegments = 73 + Math.floor((wireLengthInWavelengths - 0.5) * segmentsPerWavelength);
		} else if (wireLengthInWavelengths >= 0.2) {
			numSegments = 47 + Math.floor(((0.3 - (0.5 - wireLengthInWavelengths))) / 0.3 * (73 - 47));
		}

		if (numSegments % 2 === 0) {
			numSegments++;
		}
	}
	// numSegments = 5;
	wireObj.numSegments = numSegments;
	if (wireObj.numSegmentsPerWavelength) {
		numSegments = Math.round(wireLengthInWavelengths * wireObj.numSegmentsPerWavelength);
		wireObj.numSegments = Math.round(wireLengthInWavelengths * wireObj.numSegmentsPerWavelength);
	}

	const segmentLength = wireLength / numSegments;
	wireObj.segmentLength = segmentLength;
	const numSubsegments = manuallySetWireProps.numSubsegments || 80;
	wireObj.numSubsegments = numSubsegments;

	let totalPrecedingSegments = 0;
	wireId = parseInt(wireId);
	for (let currentWireId = wireId - 1; currentWireId >= 0; currentWireId--) {
		if (this.wireDataById[currentWireId]) {
			totalPrecedingSegments = this.wireDataById[currentWireId].totalPrecedingSegments + this.wireDataById[currentWireId].numSegments;
			break;
		}
	}
	wireObj.totalPrecedingSegments = totalPrecedingSegments;

	const x1 = wireObj.x1 || 0;
	const y1 = wireObj.y1 || 0;
	const z1 = wireObj.z1 || 0;
	const x2 = wireObj.x2 || 0;
	const y2 = wireObj.y2 || 0;
	const z2 = wireObj.z2 || 0;

	wireObj.azimuthAngle = this.computeAzimuthAngleInDeg(x1, y1, x2, y2);
	wireObj.elevationAngle = this.computeElevationAngleInDeg(x1, y1, z1, x2, y2, z2);
	
	const segmentArr = [];

	for (var i = 0; i < numSegments; i++) {
		const absXSegStart = x1 + (i / numSegments) * (x2 - x1);
		const absXSegEnd = x1 + ((i + 1) / numSegments) * (x2 - x1);
		const absYSegStart = y1 + (i / numSegments) * (y2 - y1);
		const absYSegEnd = y1 + ((i + 1) / numSegments) * (y2 - y1);
		const absZSegStart = z1 + (i / numSegments) * (z2 - z1);
		const absZSegEnd = z1 + ((i + 1) / numSegments) * (z2 - z1);

		segmentArr.push({
			segStart: segmentLength * i,
			absXSegStart: absXSegStart,
			absYSegStart: absYSegStart,
			absZSegStart: absZSegStart,
			segEnd: segmentLength * i + segmentLength,
			absXSegEnd: absXSegEnd,
			absYSegEnd: absYSegEnd,
			absZSegEnd: absZSegEnd,
			segCenter: segmentLength * i + segmentLength / 2,
			absXSegCenter: (absXSegStart + absXSegEnd) / 2,
			absYSegCenter: (absYSegStart + absYSegEnd) / 2,
			absZSegCenter: (absZSegStart + absZSegEnd) / 2,
			segInfluencePoint: this.getSegmentCenterWithAddedOffsetFromTheRadius(absXSegStart, absYSegStart, absZSegStart, absXSegEnd, absYSegEnd, absZSegEnd),
			subSegmentArr: [],
		});

		const subSegmentLength = segmentLength / numSubsegments;

		for (var j = 0; j < numSubsegments; j += 1) {
			segmentArr[segmentArr.length - 1].subSegmentArr.push({
				subSegStart: segmentLength * i + subSegmentLength * j,
				subSegEnd: segmentLength * i + subSegmentLength * j + subSegmentLength,
				subSegCenter: segmentLength * i + subSegmentLength * j + subSegmentLength * 0.5,
			});
		}
	}

	wireObj.segmentArr = segmentArr;

	return wireObj;
}

// checked
this.getSegmentCenterWithAddedOffsetFromTheRadius = (x1, y1, z1, x2, y2, z2) => {	
	const deltaX = x2 - x1;
	const deltaY = y2 - y1;
	const xyLength = sqrt(pow(deltaX, 2) + pow(deltaY, 2));
	const angleAboveXAxis = Math.atan2(deltaY, deltaX);
	const deltaZ = z2 - z1;

	// clockwise rotation: (b, -a)
	const a = xyLength;
	const b = deltaZ;

	const rotatedVectorOriginalLength = sqrt(a * a + b * b);
	const normalVectorLength = this.radiusFactor * simService.wavelength;

	const clockwiseNormalVector = [
		b * normalVectorLength / rotatedVectorOriginalLength,
		-a * normalVectorLength / rotatedVectorOriginalLength
	];

	const clockwiseNormalVectorTransformedBackToXYZ = [
		(b * normalVectorLength / rotatedVectorOriginalLength) * cos(angleAboveXAxis),
		(b * normalVectorLength / rotatedVectorOriginalLength) * sin(angleAboveXAxis),		
		-a * normalVectorLength / rotatedVectorOriginalLength
	]

	const segmentCenter = [(x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2];

	return [segmentCenter[0] + clockwiseNormalVectorTransformedBackToXYZ[0], segmentCenter[1] + clockwiseNormalVectorTransformedBackToXYZ[1], segmentCenter[2] + clockwiseNormalVectorTransformedBackToXYZ[2]];
}

this.computeAzimuthAngleInDeg = (x1, y1, x2, y2) => {
	let azimuthAngle = 90;
	if (x2 - x1 === 0) {
		if (y2 - y1 < 0) {
			azimuthAngle = 270;
		}
	} else {
		azimuthAngle = Math.atan((y2 - y1) / (x2 - x1)) * 180 / PI;
		// second quadrant
		if (x2 - x1 < 0 && y2 - y1 >= 0) {
			azimuthAngle = 90 + 90 - azimuthAngle
		}
		// third quadrant
		if (x2 - x1 < 0 && y2 - y1 < 0) {
			azimuthAngle = azimuthAngle + 180;
		}
		// fourth quadrant
		if (x2 > x1 && y2 - y1 < 0) {
			azimuthAngle = 360 - azimuthAngle;
		}
	}

	return azimuthAngle;
}

this.computeElevationAngleInDeg = (x1, y1, z1, x2, y2, z2) => {
	let elevationAngle = 0;
	if (x1 !== x2 && y2 !== y1) {
		elevationAngle = (PI/2 - Math.atan(Math.abs(z2 - z1) / sqrt(pow(x2 - x1, 2) + pow(y2 - y1, 2)))) * 180 / PI;
		if (z2 - z1 < 0) {
			elevationAngle = 180 - elevationAngle;
		}
	} else if (z2 - z1 < 0) {
		elevationAngle = 180;
	}

	return elevationAngle;
}

this.setupWireSegmentArrsOnLoad = () => {
	this.totalNumSegments = 0;

	for (const wireId in this.wireDataById) {
		const wireObj = this.setWireParams(wireId, {});
		this.totalNumSegments += wireObj.numSegments;
		if (wireObj.excitation) {
			this._setExcitationOnWireObject(wireObj, wireObj.excitation);
		}
		if (wireObj.load) {
			this._setLoadOnWireObject(wireObj, wireObj.load);
		}
	}
}

this.updateWiresOnFrequencyChange = () => {
	for (const wireId in this.wireDataById) {
		const wireObj = this.wireDataById[wireId];

		const oldNumSegments = wireObj.numSegments;

		this.setWireParams(wireId, {});

		this.totalNumSegments -= oldNumSegments;
		this.totalNumSegments += wireObj.numSegments;

		if (wireObj.excitation) {
			console.log('update excitation')
			this._setExcitationOnWireObject(wireObj, wireObj.excitation);
		}
		if (wireObj.load) {
			console.log('update load')
			this._setLoadOnWireObject(wireObj, wireObj.load);
		}
	}
}

this.updateWiresOnExcitationOrLoadChange = (updatedWireId) => {
	updatedWireId = parseInt(updatedWireId);
	const updatedWireObj = this.wireDataById[updatedWireId];

	const oldNumSegments = updatedWireObj.numSegments;

	this.setWireParams(updatedWireId, {});

	this.totalNumSegments -= oldNumSegments;
	this.totalNumSegments += updatedWireObj.numSegments;

	const numSegmentsDelta = (-oldNumSegments + updatedWireObj.numSegments);

	for (let wireId in this.wireDataById) {
		wireId = parseInt(wireId);

		if (wireId <= updatedWireId) {
			continue;
		}

		const wireObj = this.wireDataById[wireId];
		wireObj.totalPrecedingSegments += numSegmentsDelta;
	}
}

}
