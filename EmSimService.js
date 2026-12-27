ElectromagneticSimulationService = function() {
const pow = Math.pow;
const abs = Math.abs;
const sqrt = Math.sqrt;

const PI = Math.PI;
const cos = Math.cos;
const sin = Math.sin;

const c = 299792458 // 3 * pow(10, 8); // speed of light
const u0 = 4 * PI * pow(10, -7); // magnetic permeability
const e0 = 1 / (u0 * c * c); // 8.85 * pow(10, -12) // electric permittivity

this.frequency;
this.wavelength;
// this.radius; // radius away from the center of the wire, where the influence of the current is computed
// this.radiusSquared;
this.beta;
this.betaSquared;
// this.radiusFactor = 0.001;

this.simRunning = false;

this.solutionColumn;

this.setFrequency = (frequency) => {
	if (frequency !== this.frequency) {
		this.frequency = frequency;
		this.wavelength = c / this.frequency;
		wireService.radius = this.wavelength * wireService.radiusFactor;
		wireService.radiusSquared = wireService.radius * wireService.radius;
		this.beta = 2 * PI / this.wavelength;
		this.betaSquared = this.beta * this.beta;

		wireService.updateWiresOnFrequencyChange();
		
		return true;
	}

	return false;
}
this.setFrequency(300 * pow(10, 6));

this.getFrequency = () => {
	return this.frequency;
}

this.overallInfluenceMatrix2 = [];
this.overallBColumn2 = [];

// this could be done better
this.getAbsPosXYZValueOfSubSegmentCenter = (wireObj, segmentIndex, subSegmentIndex) => {
	const wireSeg = wireObj.segmentArr[segmentIndex];

	const absXSegStart = wireSeg.absXSegStart;
	const absYSegStart = wireSeg.absYSegStart;
	const absZSegStart = wireSeg.absZSegStart;

	const absXSegEnd = wireSeg.absXSegEnd;
	const absYSegEnd = wireSeg.absYSegEnd;
	const absZSegEnd = wireSeg.absZSegEnd;

	// this is for wire as a whole - could have been done once per wire
	const unitVectorAlongSegment = [(absXSegEnd - absXSegStart) / wireObj.segmentLength, (absYSegEnd - absYSegStart) / wireObj.segmentLength, (absZSegEnd - absZSegStart) / wireObj.segmentLength];

	const wireSubsegment = wireSeg.subSegmentArr[subSegmentIndex];

	// subSegCenter is absolute value of the distance from the origin of the wire as a whole to the center of a particular subsegment within the segment in question
	return [wireObj.x1 + wireSubsegment.subSegCenter * unitVectorAlongSegment[0], wireObj.y1 + wireSubsegment.subSegCenter * unitVectorAlongSegment[1], wireObj.z1 + wireSubsegment.subSegCenter * unitVectorAlongSegment[2]];
}

this.getDistanceBetweenSubSegmentCenterToRemoteSegmentInfluencePoint = (wireObj1, segIndexInWire1, subSegIndexInWire1, wireObj2, segIndexInWire2) => {
	const [subSeg1CenterX, subSeg1CenterY, subSeg1CenterZ] = this.getAbsPosXYZValueOfSubSegmentCenter(wireObj1, segIndexInWire1, subSegIndexInWire1);

	const [seg2InfluencePointX, seg2InfluencePointY, seg2InfluencePointZ] = wireObj2.segmentArr[segIndexInWire2].segInfluencePoint;

	return sqrt(pow(seg2InfluencePointX - subSeg1CenterX, 2) + pow(seg2InfluencePointY - subSeg1CenterY, 2) + pow(seg2InfluencePointZ - subSeg1CenterZ, 2));
}

// unused
this.getComponentOfUnitVecAlongSeg2ThatsTangentialToUnitVecAlongSeg1 = (wireObj1, segIndexInWire1, wireObj2, segIndexInWire2) => {
	let seg1XVecComp = wireObj1.segmentArr[segIndexInWire1].absXSegEnd - wireObj1.segmentArr[segIndexInWire1].absXSegStart;
	let seg1YVecComp = wireObj1.segmentArr[segIndexInWire1].absYSegEnd - wireObj1.segmentArr[segIndexInWire1].absYSegStart;
	let seg1ZVecComp = wireObj1.segmentArr[segIndexInWire1].absZSegEnd - wireObj1.segmentArr[segIndexInWire1].absZSegStart;

	seg1XVecComp /= wireObj1.segmentLength;
	seg1YVecComp /= wireObj1.segmentLength;
	seg1ZVecComp /= wireObj1.segmentLength;

	// the above can be replaced by a call to getUnitVecThatsTangentToWireObj

	let seg2XVecComp = wireObj2.segmentArr[segIndexInWire2].absXSegEnd - wireObj2.segmentArr[segIndexInWire2].absXSegStart;
	let seg2YVecComp = wireObj2.segmentArr[segIndexInWire2].absYSegEnd - wireObj2.segmentArr[segIndexInWire2].absYSegStart;
	let seg2ZVecComp = wireObj2.segmentArr[segIndexInWire2].absZSegEnd - wireObj2.segmentArr[segIndexInWire2].absZSegStart;

	seg2XVecComp /= wireObj2.segmentLength;
	seg2YVecComp /= wireObj2.segmentLength;
	seg2ZVecComp /= wireObj2.segmentLength;

	// the above can be replaced by a call to getUnitVecThatsTangentToWireObj

	return seg1XVecComp * seg2XVecComp + seg1YVecComp * seg2YVecComp + seg1ZVecComp * seg2ZVecComp;
}

// since this can be negative need to check in book and test formula
this.breakDistanceBetweenTwoPointsToTangentAndNormalToWireHousingPoint1 = (x1, y1, z1, x2, y2, z2, unitVecTangentToWire1) => {
	const vecPt1ToPt2 = [x2 - x1, y2 - y1, z2 - z1];

	const lengthTangentToWire1OfVecPt1ToPt2 = vecPt1ToPt2[0] * unitVecTangentToWire1[0] + vecPt1ToPt2[1] * unitVecTangentToWire1[1] + vecPt1ToPt2[2] * unitVecTangentToWire1[2];
	const lengthBetweenPts1And2 = sqrt(pow(x2 - x1, 2) + pow(y2 - y1, 2) + pow(z2 - z1, 2));

	const lengthNormalToWire1OfVecPt1ToPt2 = sqrt(Math.max(0, pow(lengthBetweenPts1And2, 2) - pow(lengthTangentToWire1OfVecPt1ToPt2, 2)));

	return [lengthTangentToWire1OfVecPt1ToPt2, lengthNormalToWire1OfVecPt1ToPt2, lengthBetweenPts1And2];
}

// checked, need to add loads, and dot product for non-tangential wires
this.calculateCurrentsByMethodOfMoments = () => {
	if (Object.keys(wireService.wireDataById).length === 0) {
		alert('Please add an antenna wire first...');
		return false;
	}

	this.setupOverallInfluenceMatrix();

	for (let wireId in wireService.wireDataById) {
		const wireObj = wireService.wireDataById[wireId];

		const influenceMatrix = this.getInfluenceMatrixOfAllSegmentsOnAllSegmentsInSameWire(wireObj.segmentArr, wireObj.numSubsegments, wireObj.segmentLength, wireObj.load);
		
		let startMatrixRealOnRealInfluenceRow = wireObj.totalPrecedingSegments; // this is global indexing and not just intra-wire indexing - it means how many segments came before the zero segment of the current wire
		let startMatrixImaginaryOnRealInfluenceRow = wireObj.totalPrecedingSegments; // this is global indexing and not just intra-wire indexing - it means how many segments came before the zero segment of the current wire

		let startMatrixRealOnRealInfluenceCol = wireObj.totalPrecedingSegments; // this is global indexing and not just intra-wire indexing - it means how many segments came before the zero segment of the current wire
		let startMatrixImaginaryOnRealInfluenceCol = wireService.totalNumSegments + wireObj.totalPrecedingSegments;

		let startMatrixRealOnImaginaryInfluenceRow = wireService.totalNumSegments + wireObj.totalPrecedingSegments; 
		let startMatrixImaginaryOnImaginaryInfluenceRow = wireService.totalNumSegments + wireObj.totalPrecedingSegments;

		let startMatrixRealOnImaginaryInfluenceCol = wireObj.totalPrecedingSegments;
		let startMatrixImaginaryOnImaginaryInfluenceCol = wireService.totalNumSegments + wireObj.totalPrecedingSegments;

		// real on real
		for (var i = 0; i < influenceMatrix.length / 2; i++) {
			for (var j = 0; j < influenceMatrix.length / 2; j++) {
				this.overallInfluenceMatrix2[startMatrixRealOnRealInfluenceRow + i][startMatrixRealOnRealInfluenceCol + j] = influenceMatrix[i][j];
			}
		}

		// imaginary on real
		for (var i = 0; i < influenceMatrix.length / 2; i++) {
			for (var j = 0; j < influenceMatrix.length / 2; j++) {
				this.overallInfluenceMatrix2[startMatrixImaginaryOnRealInfluenceRow + i][startMatrixImaginaryOnRealInfluenceCol + j] = influenceMatrix[i][influenceMatrix.length / 2 + j];
			}
		}

		// real on imaginary
		for (var i = 0; i < influenceMatrix.length / 2; i++) {
			for (var j = 0; j < influenceMatrix.length / 2; j++) {
				this.overallInfluenceMatrix2[startMatrixRealOnImaginaryInfluenceRow + i][startMatrixRealOnImaginaryInfluenceCol + j] = influenceMatrix[influenceMatrix.length / 2 + i][j];
			}
		}

		// imaginary on imaginary
		for (var i = 0; i < influenceMatrix.length / 2; i++) {
			for (var j = 0; j < influenceMatrix.length / 2; j++) {
				this.overallInfluenceMatrix2[startMatrixImaginaryOnImaginaryInfluenceRow + i][startMatrixImaginaryOnImaginaryInfluenceCol + j] = influenceMatrix[influenceMatrix.length / 2 + i][influenceMatrix.length / 2 + j];
			}
		}

		// missing in multiwire interactions: reduction of A when not tangential

		if (wireObj.excitation) {
			const segmentLength = wireObj.segmentLength;
			const excitationSegIndex = wireObj.excitation.segmentIndex;
			this.overallBColumn2[startMatrixRealOnRealInfluenceRow + excitationSegIndex] = 2 * PI * this.frequency * e0 * wireObj.excitation.imagVoltagePhasor / segmentLength; // wireObj.excitation.imagVoltagePhasor / segmentLength;
			this.overallBColumn2[wireService.totalNumSegments + wireObj.totalPrecedingSegments + excitationSegIndex] = -2 * PI * this.frequency * e0 * wireObj.excitation.realVoltagePhasor / segmentLength; // wireObj.excitation.imagVoltagePhasor / segmentLength;
		}

		for (let wireId2 in wireService.wireDataById) {
			if (wireId2 === wireId) {
				continue;
			}

			const wireObj1 = wireObj;
			const wireObj2 = wireService.wireDataById[wireId2];

			// console.log(`wireId1: ${wireId}, wireId2: ${wireId2}`);
			// console.log(`wireId1: ${wireObj1.numSegments}`);
			// console.log(`wireId2: ${wireObj2.numSegments}`);

			const influenceMatrixWire1OnWire2 = this.getInfluenceMatrixOfWire1OnWire2(wireObj1, wireObj2);

			// should be the row indices of wire 2, and in a row of wire 2, the columns per the segment indices of wire1
			startMatrixRealOnRealInfluenceRow = wireObj2.totalPrecedingSegments; // this is global indexing and not just intra-wire indexing - it means how many segments came before the zero segment of the current wire
			startMatrixImaginaryOnRealInfluenceRow = wireObj2.totalPrecedingSegments; // this is global indexing and not just intra-wire indexing - it means how many segments came before the zero segment of the current wire

			startMatrixRealOnRealInfluenceCol = wireObj1.totalPrecedingSegments; // this is global indexing and not just intra-wire indexing - it means how many segments came before the zero segment of the current wire
			startMatrixImaginaryOnRealInfluenceCol = wireService.totalNumSegments + wireObj1.totalPrecedingSegments;

			startMatrixRealOnImaginaryInfluenceRow = wireService.totalNumSegments + wireObj2.totalPrecedingSegments;
			startMatrixImaginaryOnImaginaryInfluenceRow = wireService.totalNumSegments + wireObj2.totalPrecedingSegments;

			startMatrixRealOnImaginaryInfluenceCol = wireObj1.totalPrecedingSegments;
			startMatrixImaginaryOnImaginaryInfluenceCol = wireService.totalNumSegments + wireObj1.totalPrecedingSegments;

			// real on real (wire 1 source, wire 2 target)
			for (var i = 0; i < influenceMatrixWire1OnWire2.length / 2; i++) {
				for (var j = 0; j < influenceMatrixWire1OnWire2[0].length / 2; j++) {
					this.overallInfluenceMatrix2[startMatrixRealOnRealInfluenceRow + i][startMatrixRealOnRealInfluenceCol + j] = influenceMatrixWire1OnWire2[i][j];
					let x = this.overallInfluenceMatrix2[startMatrixRealOnRealInfluenceRow + i][startMatrixRealOnRealInfluenceCol + j];
					if (x === 0) { console.log('zero influence'); }
					if (!Number.isFinite(x)) { console.log('error'); }
				}
			}

			// imaginary on real (wire 1 source, wire 2 target)
			for (var i = 0; i < influenceMatrixWire1OnWire2.length / 2; i++) {
				for (var j = 0; j < influenceMatrixWire1OnWire2[0].length / 2; j++) {
					this.overallInfluenceMatrix2[startMatrixImaginaryOnRealInfluenceRow + i][startMatrixImaginaryOnRealInfluenceCol + j] = influenceMatrixWire1OnWire2[i][influenceMatrixWire1OnWire2[0].length / 2 + j];
					let x = this.overallInfluenceMatrix2[startMatrixImaginaryOnRealInfluenceRow + i][startMatrixImaginaryOnRealInfluenceCol + j];
					if (x === 0) { console.log('zero influence'); }
					if (!Number.isFinite(x)) { console.log('error'); }
				}
			}

			// real on imaginary (wire 1 source, wire 2 target)
			for (var i = 0; i < influenceMatrixWire1OnWire2.length / 2; i++) {
				for (var j = 0; j < influenceMatrixWire1OnWire2[0].length / 2; j++) {
					this.overallInfluenceMatrix2[startMatrixRealOnImaginaryInfluenceRow + i][startMatrixRealOnImaginaryInfluenceCol + j] = influenceMatrixWire1OnWire2[influenceMatrixWire1OnWire2.length / 2 + i][j];
					let x = this.overallInfluenceMatrix2[startMatrixRealOnImaginaryInfluenceRow + i][startMatrixRealOnImaginaryInfluenceCol + j];
					if (x === 0) { console.log('zero influence'); }
					if (!Number.isFinite(x)) { console.log('error'); }
				}
			}

			// imaginary on imaginary (wire 1 source, wire 2 target)
			for (var i = 0; i < influenceMatrixWire1OnWire2.length / 2; i++) {
				for (var j = 0; j < influenceMatrixWire1OnWire2[0].length / 2; j++) {
					this.overallInfluenceMatrix2[startMatrixImaginaryOnImaginaryInfluenceRow + i][startMatrixImaginaryOnImaginaryInfluenceCol + j] = influenceMatrixWire1OnWire2[influenceMatrixWire1OnWire2.length / 2 + i][influenceMatrixWire1OnWire2[0].length / 2 + j];
					let x = this.overallInfluenceMatrix2[startMatrixImaginaryOnImaginaryInfluenceRow + i][startMatrixImaginaryOnImaginaryInfluenceCol + j];
					if (x === 0) { console.log('zero influence'); }
					if (!Number.isFinite(x)) { console.log('error'); }
				}
			}
		}
	}

	this.solutionColumn = solveMatrix(this.overallInfluenceMatrix2, this.overallBColumn2);
	return this.solutionColumn;
}

this.getInfluenceMatrixOfAllSegmentsOnAllSegmentsInSameWire = (segmentArr, numSubsegments, segmentLength, load) => {
	const radius = wireService.radius;
	const radiusSquared = wireService.radiusSquared;
	const beta = this.beta;
	const betaSquared = this.betaSquared;

	let factor_to_convert_load_from_potential_across_whole_seg_to_point_E = 0;
	if (load) {
		factor_to_convert_load_from_potential_across_whole_seg_to_point_E = (1 / segmentLength * numSubsegments) / segmentLength;
	}

	const influenceMatrix = [];

	for (let i = 0; i < segmentArr.length * 2; i++) {
		influenceMatrix.push([]);

		for (let j = 0; j < segmentArr.length * 2; j++) {
			influenceMatrix[i].push(0);
		}
	};

	for (let originSegIndex = 0; originSegIndex < segmentArr.length; originSegIndex++) {
		for (let targetSegIndex = 0; targetSegIndex < segmentArr.length; targetSegIndex++) {
			const targetSegCenter = segmentArr[targetSegIndex].segCenter;

			let totalRealInfluenceOnTargetByOriginFromReal = 0;
			let totalRealInfluenceOnTargetByOriginFromImaginary = 0;
			let totalImaginaryInfluenceOnTargetByOriginFromReal = 0;
			let totalImaginaryInfluenceOnTargetByOriginFromImaginary = 0;

			const originSubSegmentArr = segmentArr[originSegIndex].subSegmentArr;
			for (let originSubSegIndex = 0; originSubSegIndex < originSubSegmentArr.length; originSubSegIndex++) {
				const subSegmentCenter = originSubSegmentArr[originSubSegIndex].subSegCenter;

				const segDistance = Math.sqrt(radiusSquared + Math.pow(targetSegCenter - subSegmentCenter, 2));

				const R = segDistance;
				const a = radius;
        
				const A = 2*(R*R) - 3*(a*a) + betaSquared*(a*a)*(R*R);
				const B = beta*(2*R*R*R - 3*a*a*R);

				let realInfluence = (cos(beta*R)*A + sin(beta*R)*B) / (4 * PI * Math.pow(R,5));
				let imaginaryInfluence = (B*cos(beta*R) - A*sin(beta*R)) / (4 * PI * Math.pow(R,5));

				if (load && load.segmentIndex === originSegIndex && originSegIndex === targetSegIndex) {
					// (R + j * X) * I = Vab = Va - Vb = Elumped * length 
					// (jR - X) / length * I = j * Elumped // * j / length
					// the segment current balances Einc through the Escat channel, but in choosing the current that makes up Escat, it also pays or balances Einc through the added channel of the potential drop through the lump element
					// j * (Einc + Escat) = j * Elumped = (jR - X) / length * I
					// j * (Einc - Elumped + Escat) = j * (0) // here it's intutitve that the lumped E is paid from the incident and goes to leave less for Escat - it's in the same direction as Einc, but it's paid from it, leaving the rest to be balanced by Escat in the opposite direction.
					// j * Einc  + (-jR + X) / length * I + j * Escat = = 0

					realInfluence += ((load.loadReactance / numSubsegments * 2 * PI * this.frequency * e0) * factor_to_convert_load_from_potential_across_whole_seg_to_point_E);
					imaginaryInfluence += ((-load.loadResistance / numSubsegments * 2 * PI * this.frequency * e0) * factor_to_convert_load_from_potential_across_whole_seg_to_point_E);
				}

				totalRealInfluenceOnTargetByOriginFromReal += (realInfluence * segmentLength / numSubsegments);
				totalRealInfluenceOnTargetByOriginFromImaginary += (-imaginaryInfluence * segmentLength / numSubsegments);

				totalImaginaryInfluenceOnTargetByOriginFromReal += (imaginaryInfluence * segmentLength / numSubsegments);
				totalImaginaryInfluenceOnTargetByOriginFromImaginary += (realInfluence * segmentLength / numSubsegments);
			}

			influenceMatrix[targetSegIndex][originSegIndex] = totalRealInfluenceOnTargetByOriginFromReal;
			influenceMatrix[targetSegIndex][originSegIndex + segmentArr.length] = totalRealInfluenceOnTargetByOriginFromImaginary;

			influenceMatrix[targetSegIndex + segmentArr.length][originSegIndex] = totalImaginaryInfluenceOnTargetByOriginFromReal;
			influenceMatrix[targetSegIndex + segmentArr.length][originSegIndex + segmentArr.length] = totalImaginaryInfluenceOnTargetByOriginFromImaginary;
		}
	}

	return influenceMatrix;	
}

this.getInfluenceMatrixOfWire1OnWire2 = (wireObj1, wireObj2) => {
	const influenceMatrixWire1OnWire2 = [];

	for (let i = 0; i < wireObj2.numSegments * 2; i++) {
		influenceMatrixWire1OnWire2.push([]);

		for (let j = 0; j < wireObj1.numSegments * 2; j++) {
			influenceMatrixWire1OnWire2[i].push(0);
		}
	};

	const unitVecTangentToWire1 = [(wireObj1.x2 - wireObj1.x1) / wireObj1.wireLength, (wireObj1.y2 - wireObj1.y1) / wireObj1.wireLength, (wireObj1.z2 - wireObj1.z1) / wireObj1.wireLength];
	const unitVecTangentToWire2 = [(wireObj2.x2 - wireObj2.x1) / wireObj2.wireLength, (wireObj2.y2 - wireObj2.y1) / wireObj2.wireLength, (wireObj2.z2 - wireObj2.z1) / wireObj2.wireLength];
	// const tangentFactorOfWire1InDirectionOfWire2 = unitVecTangentToWire1[0] * unitVecTangentToWire2[0] + unitVecTangentToWire1[1] * unitVecTangentToWire2[1] + unitVecTangentToWire1[2] * unitVecTangentToWire2[2];
	// console.log('tangentFactorOfWire1InDirectionOfWire2: ' + tangentFactorOfWire1InDirectionOfWire2);

	for (let originSegIndex = 0; originSegIndex < wireObj1.segmentArr.length; originSegIndex++) {

		for (let targetSegIndex = 0; targetSegIndex < wireObj2.segmentArr.length; targetSegIndex++) {

			const targetSegInfluencePoint = wireObj2.segmentArr[targetSegIndex].segInfluencePoint;

			let totalRealInfluenceOnTargetByOriginFromReal = 0;
			let totalRealInfluenceOnTargetByOriginFromImaginary = 0;
			let totalImaginaryInfluenceOnTargetByOriginFromReal = 0;
			let totalImaginaryInfluenceOnTargetByOriginFromImaginary = 0;

			const originSubSegmentArr = wireObj1.segmentArr[originSegIndex].subSegmentArr;

			for (let originSubSegIndex = 0; originSubSegIndex < originSubSegmentArr.length; originSubSegIndex++) {

				const absPosXYZValueOfSubSegCenter = this.getAbsPosXYZValueOfSubSegmentCenter(wireObj1, originSegIndex, originSubSegIndex);

				const [tangentialDistance, perpendicularDistance, totalDistance] = this.breakDistanceBetweenTwoPointsToTangentAndNormalToWireHousingPoint1(absPosXYZValueOfSubSegCenter[0], absPosXYZValueOfSubSegCenter[1], absPosXYZValueOfSubSegCenter[2], targetSegInfluencePoint[0], targetSegInfluencePoint[1], targetSegInfluencePoint[2], unitVecTangentToWire1);
				
				// const a = perpendicularDistance;
				const R = totalDistance;

				if (R < wireService.radius) {
					console.log(`ignoring: ${originSegIndex}.${originSubSegIndex}, ${targetSegIndex}, R: ${totalDistance}, radius: ${wireService.radius}`);
					continue;
				}

				/*const A = 2*(R*R) - 3*(a*a) + betaSquared*(a*a)*(R*R);
				const B = beta*(2*R*R*R - 3*a*a*R);

				const realInfluence = (cos(beta*R)*A + sin(beta*R)*B) / (4 * PI * Math.pow(R,5));
				const imaginaryInfluence = (B*cos(beta*R) - A*sin(beta*R)) / (4 * PI * Math.pow(R,5));*/

				const JtoEInfluenceFactors = this.getInfluenceOfSourceSeg1OnTargetSeg2(unitVecTangentToWire1, absPosXYZValueOfSubSegCenter, unitVecTangentToWire2, targetSegInfluencePoint, this.frequency); // new

				const realInfluenceD = JtoEInfluenceFactors[1] * (2 * PI * this.frequency * e0);
				const imaginaryInfluenceD = JtoEInfluenceFactors[0] * (2 * PI * this.frequency * e0);

				/*totalRealInfluenceOnTargetByOriginFromReal += (tangentFactorOfWire1InDirectionOfWire2 * realInfluence * wireObj1.segmentLength / wireObj1.numSubsegments);
				totalRealInfluenceOnTargetByOriginFromImaginary += (tangentFactorOfWire1InDirectionOfWire2 * -imaginaryInfluence * wireObj1.segmentLength / wireObj1.numSubsegments);

				totalImaginaryInfluenceOnTargetByOriginFromReal += (tangentFactorOfWire1InDirectionOfWire2 * imaginaryInfluence * wireObj1.segmentLength / wireObj1.numSubsegments);
				totalImaginaryInfluenceOnTargetByOriginFromImaginary += (tangentFactorOfWire1InDirectionOfWire2 * realInfluence * wireObj1.segmentLength /  wireObj1.numSubsegments);*/

				totalRealInfluenceOnTargetByOriginFromReal += (realInfluenceD * wireObj1.segmentLength / wireObj1.numSubsegments);
				totalRealInfluenceOnTargetByOriginFromImaginary += (-imaginaryInfluenceD * wireObj1.segmentLength / wireObj1.numSubsegments);

				totalImaginaryInfluenceOnTargetByOriginFromReal += (imaginaryInfluenceD * wireObj1.segmentLength / wireObj1.numSubsegments);
				totalImaginaryInfluenceOnTargetByOriginFromImaginary += (realInfluenceD * wireObj1.segmentLength /  wireObj1.numSubsegments);
			}

			influenceMatrixWire1OnWire2[targetSegIndex][originSegIndex] = totalRealInfluenceOnTargetByOriginFromReal;
			influenceMatrixWire1OnWire2[targetSegIndex][wireObj1.numSegments + originSegIndex] = totalRealInfluenceOnTargetByOriginFromImaginary;

			influenceMatrixWire1OnWire2[wireObj2.numSegments + targetSegIndex][originSegIndex] = totalImaginaryInfluenceOnTargetByOriginFromReal;
			influenceMatrixWire1OnWire2[wireObj2.numSegments + targetSegIndex][wireObj1.numSegments + originSegIndex] = totalImaginaryInfluenceOnTargetByOriginFromImaginary;
		}
	}

	return influenceMatrixWire1OnWire2;
}

// checked
this.setupOverallInfluenceMatrix = () => {
	this.overallInfluenceMatrix2 = [];
	this.overallBColumn2 = [];

	let numTotalSegments = 0;
	for (let id in wireService.wireDataById) {
		const currentWire = wireService.wireDataById[id];
		if (!currentWire) {
			continue;
		}

		numTotalSegments = currentWire.totalPrecedingSegments + currentWire.numSegments;
	}

	if (numTotalSegments !== wireService.totalNumSegments) {
		alert('segment mismatch');
	}

	for (var i = 0; i < numTotalSegments * 2; i++) {
		this.overallInfluenceMatrix2[i] = [];
		this.overallBColumn2.push(0);		

		for (var j = 0; j < numTotalSegments * 2; j++) {
			this.overallInfluenceMatrix2[i].push(0);
		}
	}
}

this.getInfluenceOfSourceSeg1OnTargetSeg2 = (sourceSegVector, sourceSegCenterPoint, targetSegVector, targetSegInfluencePoint, frequency) => {
// console.time('Execution Time');
const x1 = sourceSegCenterPoint[0];
const y1 = sourceSegCenterPoint[1];
const z1 = sourceSegCenterPoint[2];

const x2 = targetSegInfluencePoint[0];
const y2 = targetSegInfluencePoint[1];
const z2 = targetSegInfluencePoint[2];

const k = 2 * PI * frequency / c;

const sourceSegLength = sqrt(sourceSegVector[0] * sourceSegVector[0] + sourceSegVector[1] * sourceSegVector[1] + sourceSegVector[2] * sourceSegVector[2]);

const initialJX = sourceSegVector[0] / sourceSegLength;
const initialJY = sourceSegVector[1] / sourceSegLength;
const initialJZ = sourceSegVector[2] / sourceSegLength;

const R = sqrt(pow(x2 - x1, 2) + pow(y2 - y1, 2) + pow(z2 - z1, 2));

const dRdx = (1 / R) * (x2 - x1);
const dRdy = (1 / R) * (y2 - y1);
const dRdz = (1 / R) * (z2 - z1);

const d_sin_kr__dx = k * dRdx * cos(k * R);
const d_sin_kr__dy = k * dRdy * cos(k * R);
const d_sin_kr__dz = k * dRdz * cos(k * R);

const d_cos_kr__dx = -k * dRdx * sin(k * R);
const d_cos_kr__dy = -k * dRdy * sin(k * R);
const d_cos_kr__dz = -k * dRdz * sin(k * R);

const d_sinKR_timesK_timesX2minusX1_dx = d_sin_kr__dx * k * x2 + sin(k * R) * k - d_sin_kr__dx * k * x1;
const d_sinKR_timesK_timesY2minusY1_dy = d_sin_kr__dy * k * y2 + sin(k * R) * k - d_sin_kr__dy * k * y1;
const d_sinKR_timesK_timesZ2minusZ1_dz = d_sin_kr__dz * k * z2 + sin(k * R) * k - d_sin_kr__dz * k * z1;

const d_cosKR_timesK_timesX2minusX1_dx = d_cos_kr__dx * k * x2 + cos(k * R) * k - d_cos_kr__dx * k * x1;
const d_cosKR_timesK_timesY2minusY1_dy = d_cos_kr__dy * k * y2 + cos(k * R) * k - d_cos_kr__dy * k * y1;
const d_cosKR_timesK_timesZ2minusZ1_dz = d_cos_kr__dz * k * z2 + cos(k * R) * k - d_cos_kr__dz * k * z1;

const d_cosKR_timesX2minusX1_dx = d_cos_kr__dx * x2 + cos(k * R) - d_cos_kr__dx * x1;
const d_cosKR_timesY2minusY1_dy = d_cos_kr__dy * y2 + cos(k * R) - d_cos_kr__dy * y1;
const d_cosKR_timesZ2minusZ1_dz = d_cos_kr__dz * z2 + cos(k * R) - d_cos_kr__dz * z1;

const d_sinKR_divideBy_R_dx = (d_sin_kr__dx * R - sin(k * R) * dRdx) / (R * R);
const d_sinKR_divideBy_R_dy = (d_sin_kr__dy * R - sin(k * R) * dRdy) / (R * R);
const d_sinKR_divideBy_R_dz = (d_sin_kr__dz * R - sin(k * R) * dRdz) / (R * R);

const expr1X = -sin(k * R) * k * (x2 - x1) - cos(k * R) / R * (x2 - x1);
const expr1Y = -sin(k * R) * k * (y2 - y1) - cos(k * R) / R * (y2 - y1);
const expr1Z = -sin(k * R) * k * (z2 - z1) - cos(k * R) / R * (z2 - z1);

const d_Expr1X_dx = -d_sinKR_timesK_timesX2minusX1_dx - (d_cosKR_timesX2minusX1_dx / R - cos(k * R) * (x2 - x1) * 1 / (R * R) * dRdx);
const d_Expr1Y_dy = -d_sinKR_timesK_timesY2minusY1_dy - (d_cosKR_timesY2minusY1_dy / R - cos(k * R) * (y2 - y1) * 1 / (R * R) * dRdy);
const d_Expr1Z_dz = -d_sinKR_timesK_timesZ2minusZ1_dz - (d_cosKR_timesZ2minusZ1_dz / R - cos(k * R) * (z2 - z1) * 1 / (R * R) * dRdz);

const d2Adx2Real = ( d_Expr1X_dx / (R * R) + expr1X * -2 * pow(R, -3) * dRdx );
const d2Ady2Real = ( d_Expr1Y_dy / (R * R) + expr1Y * -2 * pow(R, -3) * dRdy );
const d2Adz2Real = ( d_Expr1Z_dz / (R * R) + expr1Z * -2 * pow(R, -3) * dRdz );

const d__sinKR_divideBy_R_times_X2minusX1_dx = d_sinKR_divideBy_R_dx * (x2 - x1) + sin(k * R) / R
const d__sinKR_divideBy_R_times_Y2minusY1_dy = d_sinKR_divideBy_R_dy * (y2 - y1) + sin(k * R) / R
const d__sinKR_divideBy_R_times_Z2minusZ1_dz = d_sinKR_divideBy_R_dz * (z2 - z1) + sin(k * R) / R

const d2Adx2Imag = ( (-d_cosKR_timesK_timesX2minusX1_dx + d__sinKR_divideBy_R_times_X2minusX1_dx) / (R * R) +
(-cos(k * R) * k * (x2 - x1) + sin(k * R) / R * (x2 - x1)) * -2 * pow(R, -3) * dRdx );
const d2Ady2Imag = ( (-d_cosKR_timesK_timesY2minusY1_dy + d__sinKR_divideBy_R_times_Y2minusY1_dy) / (R * R) +
(-cos(k * R) * k * (y2 - y1) + sin(k * R) / R * (y2 - y1)) * -2 * pow(R, -3) * dRdy );
const d2Adz2Imag = ( (-d_cosKR_timesK_timesZ2minusZ1_dz + d__sinKR_divideBy_R_times_Z2minusZ1_dz) / (R * R) +
(-cos(k * R) * k * (z2 - z1) + sin(k * R) / R * (z2 - z1)) * -2 * pow(R, -3) * dRdz );


const d_dAdx_real_dy = ( ((-d_sin_kr__dy * k * (x2 - x1) - (x2 - x1) * 
(d_cos_kr__dy * (1 / R) + cos(k * R) * -1 * pow(R, -2) * dRdy)) * pow(R, -2))
+ ((-sin(k * R) * k * (x2 - x1) - cos(k * R) / R * (x2 - x1)) * -2 * pow(R, -3) * dRdy) );

const d_dAdx_real_dz = ( ((-d_sin_kr__dz * k * (x2 - x1) - (x2 - x1) * 
(d_cos_kr__dz * (1 / R) + cos(k * R) * -1 * pow(R, -2) * dRdz)) * pow(R, -2))
+ ((-sin(k * R) * k * (x2 - x1) - cos(k * R) / R * (x2 - x1)) * -2 * pow(R, -3) * dRdz) );


const d_dAdy_real_dx = ( ((-d_sin_kr__dx * k * (y2 - y1) - (y2 - y1) * 
(d_cos_kr__dx * (1 / R) + cos(k * R) * -1 * pow(R, -2) * dRdx)) * pow(R, -2))
+ ((-sin(k * R) * k * (y2 - y1) - cos(k * R) / R * (y2 - y1)) * -2 * pow(R, -3) * dRdx) );

const d_dAdy_real_dz = ( ((-d_sin_kr__dz * k * (y2 - y1) - (y2 - y1) * 
(d_cos_kr__dz * (1 / R) + cos(k * R) * -1 * pow(R, -2) * dRdz)) * pow(R, -2))
+ ((-sin(k * R) * k * (y2 - y1) - cos(k * R) / R * (y2 - y1)) * -2 * pow(R, -3) * dRdz) );


const d_dAdz_real_dx = ( ((-d_sin_kr__dx * k * (z2 - z1) - (z2 - z1) * 
(d_cos_kr__dx * (1 / R) + cos(k * R) * -1 * pow(R, -2) * dRdx)) * pow(R, -2))
+ ((-sin(k * R) * k * (z2 - z1) - cos(k * R) / R * (z2 - z1)) * -2 * pow(R, -3) * dRdx) );

const d_dAdz_real_dy = ( ((-d_sin_kr__dy * k * (z2 - z1) - (z2 - z1) * 
(d_cos_kr__dy * (1 / R) + cos(k * R) * -1 * pow(R, -2) * dRdy)) * pow(R, -2))
+ ((-sin(k * R) * k * (z2 - z1) - cos(k * R) / R * (z2 - z1)) * -2 * pow(R, -3) * dRdy) );


const d_dAdx_imag_dy = ( (-d_cos_kr__dy * k * (x2 - x1) + (x2 - x1) 
* d_sinKR_divideBy_R_dy) * pow(R, -2)
+ (-cos(k * R) * k * (x2 - x1) + sin(k * R) / R * (x2 - x1))
* -2 * pow(R, -3) * dRdy );

const d_dAdx_imag_dz = ( (-d_cos_kr__dz * k * (x2 - x1) + (x2 - x1) 
* d_sinKR_divideBy_R_dz) * pow(R, -2)
+ (-cos(k * R) * k * (x2 - x1) + sin(k * R) / R * (x2 - x1))
* -2 * pow(R, -3) * dRdz );


const d_dAdy_imag_dx = ( (-d_cos_kr__dx * k * (y2 - y1) + (y2 - y1) 
* d_sinKR_divideBy_R_dx) * pow(R, -2)
+ (-cos(k * R) * k * (y2 - y1) + sin(k * R) / R * (y2 - y1))
* -2 * pow(R, -3) * dRdx );

const d_dAdy_imag_dz = ( (-d_cos_kr__dz * k * (y2 - y1) + (y2 - y1) 
* d_sinKR_divideBy_R_dz) * pow(R, -2)
+ (-cos(k * R) * k * (y2 - y1) + sin(k * R) / R * (y2 - y1))
* -2 * pow(R, -3) * dRdz );


const d_dAdz_imag_dx = ( (-d_cos_kr__dx * k * (z2 - z1) + (z2 - z1) 
* d_sinKR_divideBy_R_dx) * pow(R, -2)
+ (-cos(k * R) * k * (z2 - z1) + sin(k * R) / R * (z2 - z1))
* -2 * pow(R, -3) * dRdx );

const d_dAdz_imag_dy = ( (-d_cos_kr__dy * k * (z2 - z1) + (z2 - z1) 
* d_sinKR_divideBy_R_dy) * pow(R, -2)
+ (-cos(k * R) * k * (z2 - z1) + sin(k * R) / R * (z2 - z1))
* -2 * pow(R, -3) * dRdy );

const scalingFactor = 1 / (-u0 * e0 * 2 * PI * frequency);
const w = 2 * PI * frequency;

const dA_dT_real = w * sin(k * R) / R;
const dA_dT_imaginary = w * cos(k * R) / R;

const Ex_Real_from_real_current_influence_factor = u0 / (4 * PI) * (-(initialJX * dA_dT_real) - ((d2Adx2Imag * initialJX + d_dAdy_imag_dx * initialJY + d_dAdz_imag_dx * initialJZ) * scalingFactor));
const Ey_Real_from_real_current_influence_factor = u0 / (4 * PI) * (-(initialJY * dA_dT_real) - ((d2Ady2Imag * initialJY + d_dAdx_imag_dy * initialJX + d_dAdz_imag_dy * initialJZ) * scalingFactor));
const Ez_Real_from_real_current_influence_factor = u0 / (4 * PI) * (-(initialJZ * dA_dT_real) - ((d2Adz2Imag * initialJZ + d_dAdx_imag_dz * initialJX + d_dAdy_imag_dz * initialJY) * scalingFactor));
const Ex_Real_from_imag_current_influence_factor = u0 / (4 * PI) * (-(-initialJX * dA_dT_imaginary) -(d2Adx2Real * initialJX + d_dAdy_real_dx * initialJY + d_dAdz_real_dx * initialJZ) * scalingFactor);
const Ey_Real_from_imag_current_influence_factor = u0 / (4 * PI) * (-(-initialJY * dA_dT_imaginary) -(d2Ady2Real * initialJY + d_dAdx_real_dy * initialJX + d_dAdz_real_dy * initialJZ) * scalingFactor);
const Ez_Real_from_imag_current_influence_factor = u0 / (4 * PI) * (-(-initialJZ * dA_dT_imaginary) -(d2Adz2Real * initialJZ + d_dAdx_real_dz * initialJX + d_dAdy_real_dz * initialJY) * scalingFactor);
const Ex_Imag_from_real_current_influence_factor = u0 / (4 * PI) * (-initialJX * dA_dT_imaginary - (-(d2Adx2Real * initialJX + d_dAdy_real_dx * initialJY + d_dAdz_real_dx * initialJZ) * scalingFactor));
const Ey_Imag_from_real_current_influence_factor = u0 / (4 * PI) * (-initialJY * dA_dT_imaginary - (-(d2Ady2Real * initialJY + d_dAdx_real_dy * initialJX + d_dAdz_real_dy * initialJZ) * scalingFactor));
const Ez_Imag_from_real_current_influence_factor = u0 / (4 * PI) * (-initialJZ * dA_dT_imaginary - (-(d2Adz2Real * initialJZ + d_dAdx_real_dz * initialJX + d_dAdy_real_dz * initialJY) * scalingFactor));
const Ex_Imag_from_imag_current_influence_factor = u0 / (4 * PI) * (-initialJX * dA_dT_real - (-(-d2Adx2Imag * initialJX - d_dAdy_imag_dx * initialJY - d_dAdz_imag_dx * initialJZ) * scalingFactor));
const Ey_Imag_from_imag_current_influence_factor = u0 / (4 * PI) * (-initialJY * dA_dT_real - (-(-d2Ady2Imag * initialJY - d_dAdx_imag_dy * initialJX - d_dAdz_imag_dy * initialJZ) * scalingFactor));
const Ez_Imag_from_imag_current_influence_factor = u0 / (4 * PI) * (-initialJZ * dA_dT_real - (-(-d2Adz2Imag * initialJZ - d_dAdx_imag_dz * initialJX - d_dAdy_imag_dz * initialJY) * scalingFactor));

const targetSegLength = sqrt(targetSegVector[0] * targetSegVector[0] + targetSegVector[1] * targetSegVector[1] + targetSegVector[2] * targetSegVector[2]);
const targetSegUnitVector = [targetSegVector[0] / targetSegLength, targetSegVector[1] / targetSegLength, targetSegVector[2] / targetSegLength];

// console.timeEnd('Execution Time');

return [
    (Ex_Real_from_real_current_influence_factor * targetSegUnitVector[0] +
    Ey_Real_from_real_current_influence_factor * targetSegUnitVector[1] +
    Ez_Real_from_real_current_influence_factor * targetSegUnitVector[2])
    ,
    (Ex_Real_from_imag_current_influence_factor * targetSegUnitVector[0] +
    Ey_Real_from_imag_current_influence_factor * targetSegUnitVector[1] +
    Ez_Real_from_imag_current_influence_factor * targetSegUnitVector[2])
    ,
    (Ex_Imag_from_real_current_influence_factor * targetSegUnitVector[0] +
    Ey_Imag_from_real_current_influence_factor * targetSegUnitVector[1] +
    Ez_Imag_from_real_current_influence_factor * targetSegUnitVector[2])
    ,
    (Ex_Imag_from_imag_current_influence_factor * targetSegUnitVector[0] +
    Ey_Imag_from_imag_current_influence_factor * targetSegUnitVector[1] +
    Ez_Imag_from_imag_current_influence_factor * targetSegUnitVector[2]),
]
}

this.getEFieldBySourceSegAtTargetPoint = (sourceSegCenterPoint, sourceSegVector, sourceRealCurrent, sourceImagCurrent, targetSegInfluencePoint, frequency) => {
// console.time('Execution Time');
const x1 = sourceSegCenterPoint[0];
const y1 = sourceSegCenterPoint[1];
const z1 = sourceSegCenterPoint[2];

const x2 = targetSegInfluencePoint[0];
const y2 = targetSegInfluencePoint[1];
const z2 = targetSegInfluencePoint[2];

const k = 2 * PI * frequency / c;

const sourceSegLength = sqrt(sourceSegVector[0] * sourceSegVector[0] + sourceSegVector[1] * sourceSegVector[1] + sourceSegVector[2] * sourceSegVector[2]);

const initialJX = sourceSegVector[0] / sourceSegLength;
const initialJY = sourceSegVector[1] / sourceSegLength;
const initialJZ = sourceSegVector[2] / sourceSegLength;

const R = sqrt(pow(x2 - x1, 2) + pow(y2 - y1, 2) + pow(z2 - z1, 2));

const dRdx = (1 / R) * (x2 - x1);
const dRdy = (1 / R) * (y2 - y1);
const dRdz = (1 / R) * (z2 - z1);

const d_sin_kr__dx = k * dRdx * cos(k * R);
const d_sin_kr__dy = k * dRdy * cos(k * R);
const d_sin_kr__dz = k * dRdz * cos(k * R);

const d_cos_kr__dx = -k * dRdx * sin(k * R);
const d_cos_kr__dy = -k * dRdy * sin(k * R);
const d_cos_kr__dz = -k * dRdz * sin(k * R);

const d_sinKR_timesK_timesX2minusX1_dx = d_sin_kr__dx * k * x2 + sin(k * R) * k - d_sin_kr__dx * k * x1;
const d_sinKR_timesK_timesY2minusY1_dy = d_sin_kr__dy * k * y2 + sin(k * R) * k - d_sin_kr__dy * k * y1;
const d_sinKR_timesK_timesZ2minusZ1_dz = d_sin_kr__dz * k * z2 + sin(k * R) * k - d_sin_kr__dz * k * z1;

const d_cosKR_timesK_timesX2minusX1_dx = d_cos_kr__dx * k * x2 + cos(k * R) * k - d_cos_kr__dx * k * x1;
const d_cosKR_timesK_timesY2minusY1_dy = d_cos_kr__dy * k * y2 + cos(k * R) * k - d_cos_kr__dy * k * y1;
const d_cosKR_timesK_timesZ2minusZ1_dz = d_cos_kr__dz * k * z2 + cos(k * R) * k - d_cos_kr__dz * k * z1;

const d_cosKR_timesX2minusX1_dx = d_cos_kr__dx * x2 + cos(k * R) - d_cos_kr__dx * x1;
const d_cosKR_timesY2minusY1_dy = d_cos_kr__dy * y2 + cos(k * R) - d_cos_kr__dy * y1;
const d_cosKR_timesZ2minusZ1_dz = d_cos_kr__dz * z2 + cos(k * R) - d_cos_kr__dz * z1;

const d_sinKR_divideBy_R_dx = (d_sin_kr__dx * R - sin(k * R) * dRdx) / (R * R);
const d_sinKR_divideBy_R_dy = (d_sin_kr__dy * R - sin(k * R) * dRdy) / (R * R);
const d_sinKR_divideBy_R_dz = (d_sin_kr__dz * R - sin(k * R) * dRdz) / (R * R);

const expr1X = -sin(k * R) * k * (x2 - x1) - cos(k * R) / R * (x2 - x1);
const expr1Y = -sin(k * R) * k * (y2 - y1) - cos(k * R) / R * (y2 - y1);
const expr1Z = -sin(k * R) * k * (z2 - z1) - cos(k * R) / R * (z2 - z1);

const d_Expr1X_dx = -d_sinKR_timesK_timesX2minusX1_dx - (d_cosKR_timesX2minusX1_dx / R - cos(k * R) * (x2 - x1) * 1 / (R * R) * dRdx);
const d_Expr1Y_dy = -d_sinKR_timesK_timesY2minusY1_dy - (d_cosKR_timesY2minusY1_dy / R - cos(k * R) * (y2 - y1) * 1 / (R * R) * dRdy);
const d_Expr1Z_dz = -d_sinKR_timesK_timesZ2minusZ1_dz - (d_cosKR_timesZ2minusZ1_dz / R - cos(k * R) * (z2 - z1) * 1 / (R * R) * dRdz);

const d2Adx2Real = ( d_Expr1X_dx / (R * R) + expr1X * -2 * pow(R, -3) * dRdx );
const d2Ady2Real = ( d_Expr1Y_dy / (R * R) + expr1Y * -2 * pow(R, -3) * dRdy );
const d2Adz2Real = ( d_Expr1Z_dz / (R * R) + expr1Z * -2 * pow(R, -3) * dRdz );

const d__sinKR_divideBy_R_times_X2minusX1_dx = d_sinKR_divideBy_R_dx * (x2 - x1) + sin(k * R) / R
const d__sinKR_divideBy_R_times_Y2minusY1_dy = d_sinKR_divideBy_R_dy * (y2 - y1) + sin(k * R) / R
const d__sinKR_divideBy_R_times_Z2minusZ1_dz = d_sinKR_divideBy_R_dz * (z2 - z1) + sin(k * R) / R

const d2Adx2Imag = ( (-d_cosKR_timesK_timesX2minusX1_dx + d__sinKR_divideBy_R_times_X2minusX1_dx) / (R * R) +
(-cos(k * R) * k * (x2 - x1) + sin(k * R) / R * (x2 - x1)) * -2 * pow(R, -3) * dRdx );
const d2Ady2Imag = ( (-d_cosKR_timesK_timesY2minusY1_dy + d__sinKR_divideBy_R_times_Y2minusY1_dy) / (R * R) +
(-cos(k * R) * k * (y2 - y1) + sin(k * R) / R * (y2 - y1)) * -2 * pow(R, -3) * dRdy );
const d2Adz2Imag = ( (-d_cosKR_timesK_timesZ2minusZ1_dz + d__sinKR_divideBy_R_times_Z2minusZ1_dz) / (R * R) +
(-cos(k * R) * k * (z2 - z1) + sin(k * R) / R * (z2 - z1)) * -2 * pow(R, -3) * dRdz );


const d_dAdx_real_dy = ( ((-d_sin_kr__dy * k * (x2 - x1) - (x2 - x1) * 
(d_cos_kr__dy * (1 / R) + cos(k * R) * -1 * pow(R, -2) * dRdy)) * pow(R, -2))
+ ((-sin(k * R) * k * (x2 - x1) - cos(k * R) / R * (x2 - x1)) * -2 * pow(R, -3) * dRdy) );

const d_dAdx_real_dz = ( ((-d_sin_kr__dz * k * (x2 - x1) - (x2 - x1) * 
(d_cos_kr__dz * (1 / R) + cos(k * R) * -1 * pow(R, -2) * dRdz)) * pow(R, -2))
+ ((-sin(k * R) * k * (x2 - x1) - cos(k * R) / R * (x2 - x1)) * -2 * pow(R, -3) * dRdz) );


const d_dAdy_real_dx = ( ((-d_sin_kr__dx * k * (y2 - y1) - (y2 - y1) * 
(d_cos_kr__dx * (1 / R) + cos(k * R) * -1 * pow(R, -2) * dRdx)) * pow(R, -2))
+ ((-sin(k * R) * k * (y2 - y1) - cos(k * R) / R * (y2 - y1)) * -2 * pow(R, -3) * dRdx) );

const d_dAdy_real_dz = ( ((-d_sin_kr__dz * k * (y2 - y1) - (y2 - y1) * 
(d_cos_kr__dz * (1 / R) + cos(k * R) * -1 * pow(R, -2) * dRdz)) * pow(R, -2))
+ ((-sin(k * R) * k * (y2 - y1) - cos(k * R) / R * (y2 - y1)) * -2 * pow(R, -3) * dRdz) );


const d_dAdz_real_dx = ( ((-d_sin_kr__dx * k * (z2 - z1) - (z2 - z1) * 
(d_cos_kr__dx * (1 / R) + cos(k * R) * -1 * pow(R, -2) * dRdx)) * pow(R, -2))
+ ((-sin(k * R) * k * (z2 - z1) - cos(k * R) / R * (z2 - z1)) * -2 * pow(R, -3) * dRdx) );

const d_dAdz_real_dy = ( ((-d_sin_kr__dy * k * (z2 - z1) - (z2 - z1) * 
(d_cos_kr__dy * (1 / R) + cos(k * R) * -1 * pow(R, -2) * dRdy)) * pow(R, -2))
+ ((-sin(k * R) * k * (z2 - z1) - cos(k * R) / R * (z2 - z1)) * -2 * pow(R, -3) * dRdy) );


const d_dAdx_imag_dy = ( (-d_cos_kr__dy * k * (x2 - x1) + (x2 - x1) 
* d_sinKR_divideBy_R_dy) * pow(R, -2)
+ (-cos(k * R) * k * (x2 - x1) + sin(k * R) / R * (x2 - x1))
* -2 * pow(R, -3) * dRdy );

const d_dAdx_imag_dz = ( (-d_cos_kr__dz * k * (x2 - x1) + (x2 - x1) 
* d_sinKR_divideBy_R_dz) * pow(R, -2)
+ (-cos(k * R) * k * (x2 - x1) + sin(k * R) / R * (x2 - x1))
* -2 * pow(R, -3) * dRdz );


const d_dAdy_imag_dx = ( (-d_cos_kr__dx * k * (y2 - y1) + (y2 - y1) 
* d_sinKR_divideBy_R_dx) * pow(R, -2)
+ (-cos(k * R) * k * (y2 - y1) + sin(k * R) / R * (y2 - y1))
* -2 * pow(R, -3) * dRdx );

const d_dAdy_imag_dz = ( (-d_cos_kr__dz * k * (y2 - y1) + (y2 - y1) 
* d_sinKR_divideBy_R_dz) * pow(R, -2)
+ (-cos(k * R) * k * (y2 - y1) + sin(k * R) / R * (y2 - y1))
* -2 * pow(R, -3) * dRdz );


const d_dAdz_imag_dx = ( (-d_cos_kr__dx * k * (z2 - z1) + (z2 - z1) 
* d_sinKR_divideBy_R_dx) * pow(R, -2)
+ (-cos(k * R) * k * (z2 - z1) + sin(k * R) / R * (z2 - z1))
* -2 * pow(R, -3) * dRdx );

const d_dAdz_imag_dy = ( (-d_cos_kr__dy * k * (z2 - z1) + (z2 - z1) 
* d_sinKR_divideBy_R_dy) * pow(R, -2)
+ (-cos(k * R) * k * (z2 - z1) + sin(k * R) / R * (z2 - z1))
* -2 * pow(R, -3) * dRdy );

const scalingFactor = 1 / (-u0 * e0 * 2 * PI * frequency);
const w = 2 * PI * frequency;

const dA_dT_real = w * sin(k * R) / R;
const dA_dT_imaginary = w * cos(k * R) / R;

const Ex_Real_from_real_current_influence_factor = u0 / (4 * PI) * (-(initialJX * dA_dT_real) - ((d2Adx2Imag * initialJX + d_dAdy_imag_dx * initialJY + d_dAdz_imag_dx * initialJZ) * scalingFactor));
const Ey_Real_from_real_current_influence_factor = u0 / (4 * PI) * (-(initialJY * dA_dT_real) - ((d2Ady2Imag * initialJY + d_dAdx_imag_dy * initialJX + d_dAdz_imag_dy * initialJZ) * scalingFactor));
const Ez_Real_from_real_current_influence_factor = u0 / (4 * PI) * (-(initialJZ * dA_dT_real) - ((d2Adz2Imag * initialJZ + d_dAdx_imag_dz * initialJX + d_dAdy_imag_dz * initialJY) * scalingFactor));
const Ex_Real_from_imag_current_influence_factor = u0 / (4 * PI) * (-(-initialJX * dA_dT_imaginary) -(d2Adx2Real * initialJX + d_dAdy_real_dx * initialJY + d_dAdz_real_dx * initialJZ) * scalingFactor);
const Ey_Real_from_imag_current_influence_factor = u0 / (4 * PI) * (-(-initialJY * dA_dT_imaginary) -(d2Ady2Real * initialJY + d_dAdx_real_dy * initialJX + d_dAdz_real_dy * initialJZ) * scalingFactor);
const Ez_Real_from_imag_current_influence_factor = u0 / (4 * PI) * (-(-initialJZ * dA_dT_imaginary) -(d2Adz2Real * initialJZ + d_dAdx_real_dz * initialJX + d_dAdy_real_dz * initialJY) * scalingFactor);
const Ex_Imag_from_real_current_influence_factor = u0 / (4 * PI) * (-initialJX * dA_dT_imaginary - (-(d2Adx2Real * initialJX + d_dAdy_real_dx * initialJY + d_dAdz_real_dx * initialJZ) * scalingFactor));
const Ey_Imag_from_real_current_influence_factor = u0 / (4 * PI) * (-initialJY * dA_dT_imaginary - (-(d2Ady2Real * initialJY + d_dAdx_real_dy * initialJX + d_dAdz_real_dy * initialJZ) * scalingFactor));
const Ez_Imag_from_real_current_influence_factor = u0 / (4 * PI) * (-initialJZ * dA_dT_imaginary - (-(d2Adz2Real * initialJZ + d_dAdx_real_dz * initialJX + d_dAdy_real_dz * initialJY) * scalingFactor));
const Ex_Imag_from_imag_current_influence_factor = u0 / (4 * PI) * (-initialJX * dA_dT_real - (-(-d2Adx2Imag * initialJX - d_dAdy_imag_dx * initialJY - d_dAdz_imag_dx * initialJZ) * scalingFactor));
const Ey_Imag_from_imag_current_influence_factor = u0 / (4 * PI) * (-initialJY * dA_dT_real - (-(-d2Ady2Imag * initialJY - d_dAdx_imag_dy * initialJX - d_dAdz_imag_dy * initialJZ) * scalingFactor));
const Ez_Imag_from_imag_current_influence_factor = u0 / (4 * PI) * (-initialJZ * dA_dT_real - (-(-d2Adz2Imag * initialJZ - d_dAdx_imag_dz * initialJX - d_dAdy_imag_dz * initialJY) * scalingFactor));

// console.timeEnd('Execution Time');

return [
    (Ex_Real_from_real_current_influence_factor * sourceRealCurrent +
    Ex_Real_from_imag_current_influence_factor * sourceImagCurrent)
    ,
    (Ex_Imag_from_real_current_influence_factor * sourceRealCurrent +
    Ex_Imag_from_imag_current_influence_factor * sourceImagCurrent)
    ,
    (Ey_Real_from_real_current_influence_factor * sourceRealCurrent +
    Ey_Real_from_imag_current_influence_factor * sourceImagCurrent)
    ,
    (Ey_Imag_from_real_current_influence_factor * sourceRealCurrent +
    Ey_Imag_from_imag_current_influence_factor * sourceImagCurrent)
    ,
    (Ez_Real_from_real_current_influence_factor * sourceRealCurrent +
    Ez_Real_from_imag_current_influence_factor * sourceImagCurrent)
    ,
    (Ez_Imag_from_real_current_influence_factor * sourceRealCurrent +
    Ez_Imag_from_imag_current_influence_factor * sourceImagCurrent)  
]
}

}
