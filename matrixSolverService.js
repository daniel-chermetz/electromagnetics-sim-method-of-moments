const getUpperTriangularMatrix = (matrix, bColumn) => {
	// const pivotsByNewRowIndex = {};
 	for (let currentRow = 0; currentRow < matrix.length; currentRow++) {
	 	const currentColumn = currentRow;
	 	
	 	let diagonalCoefficient = matrix[currentRow][currentColumn];
	 	
	 	if (diagonalCoefficient === 0) {
	 		for (let i = currentRow + 1; i < matrix.length; i++) {
	 			if (matrix[i][currentColumn] !== 0) {
	 				// let originalIndexOfRowCurrentlyInOriginRow = pivotsByNewRowIndex[currentRow] !== undefined ? pivotsByNewRowIndex[currentRow] : currentRow;
	 				// pivotsByNewRowIndex[currentRow] = pivotsByNewRowIndex[i] !== undefined ? pivotsByNewRowIndex[i] : i;
	 				// pivotsByNewRowIndex[i] = originalIndexOfRowCurrentlyInOriginRow;

	 				const tempStoreOfRowToSubstituteIntoOriginalRow = matrix[i];
	 				matrix[i] = matrix[currentRow];
	 				matrix[currentRow] = tempStoreOfRowToSubstituteIntoOriginalRow;

	 				const tempStoreOfBColumnValToSubstituteIntoOriginalBColumnIndex = bColumn[i];
	 				bColumn[i] = bColumn[currentRow];
	 				bColumn[currentRow] = tempStoreOfBColumnValToSubstituteIntoOriginalBColumnIndex;
	 				break;
	 			}
	 		}
	 	}

	 	diagonalCoefficient = matrix[currentRow][currentColumn];
	 	if (diagonalCoefficient === 0) { 
	 		continue;
	 	}

	 	for (let targetRow = currentRow + 1; targetRow < matrix.length; targetRow++) {
	 		const targetRowCoefficient = matrix[targetRow][currentColumn];
	 		
	 		if (targetRowCoefficient === 0) {
	 			continue;
	 		}

	 		const ratio = targetRowCoefficient / diagonalCoefficient;

	 		for (let columnIndex = 0; columnIndex < matrix[currentRow].length; columnIndex++) {
	 			matrix[targetRow][columnIndex] += (-ratio * matrix[currentRow][columnIndex]);
	 		}

	 		bColumn[targetRow] += (-ratio * bColumn[currentRow]);
	 	}
 	}

	return [matrix, bColumn/*, pivotsByNewRowIndex*/];
}

const getSolutionColumnForUpperTriangualarMatrix = (matrix, originalBColumn) => {
	const bColumn = originalBColumn.slice();
	
	const xColumn = [];

	for (let currentRow = matrix.length - 1; currentRow >= 0; currentRow--) {
		const currentColumn = currentRow;

		let diagonalSolution = -1;
		if (matrix[currentRow][currentColumn] !== 0) {
			diagonalSolution = (bColumn[currentRow] / matrix[currentRow][currentColumn]);
		} else if (bColumn[currentRow] !== 0) {
			console.log(`verification failed: invalid solution at row ${currentRow} as checked after obtaining diagonal solution in getSolutionColumnForUpperTriangualarMatrix`);
		}

		xColumn.unshift(diagonalSolution);

		for (let rowIntoWhichToSubstituteDiagnoalSolution = currentRow - 1; rowIntoWhichToSubstituteDiagnoalSolution >= 0; rowIntoWhichToSubstituteDiagnoalSolution--) {
			bColumn[rowIntoWhichToSubstituteDiagnoalSolution] -= (matrix[rowIntoWhichToSubstituteDiagnoalSolution][currentColumn] * diagonalSolution);
		}

		if (!isSolutionValidForGivenUpperTriangularRow(matrix[currentRow], xColumn, originalBColumn[currentRow])) {
			console.log(`verification failed: invalid solution at row ${currentRow} as checked by isSolutionValidForGivenUpperTriangularRow`);
		}
	}

	return xColumn;
}

const checkIfSingularMatrix = (upperTriangularMatrix, upperTriangularBColumn) => {
	/*const rowsWithOnlyZerosByIndex = {};

	for (let i = 0; i < upperTriangularMatrix.length; i++) {
		const currentRow = upperTriangularMatrix[i];
		let foundNonZeroValInCurrentRow = false;

		for (let j = 0; j < currentRow.length; j++) {
			if (currentRow[j] !== 0) {
				foundNonZeroValInCurrentRow = true;
				break;
			}
		}

		if (!foundNonZeroValInCurrentRow) {
			if (upperTriangularBColumn[i] === 0) {
				rowsWithOnlyZerosByIndex[i] = true;
			} else {
				return true;
			}
		}
	}*/

	for (let diagonalIndex = 0; diagonalIndex < upperTriangularMatrix.length; diagonalIndex++) {
		const currentRowIndex = diagonalIndex;
		const currentRow = upperTriangularMatrix[currentRowIndex];

		if (currentRow[diagonalIndex] === 0/* && !rowsWithOnlyZerosByIndex[currentRowIndex]*/) {
			return true;
		}
	}

	return false;
}

const isSolutionValidForGivenUpperTriangularRow = (matrixUpperTriangularRow, solutionColumn, bValueOfCurrentRow) => {	
	let rowSum = 0;
	const rowLength = matrixUpperTriangularRow.length
	for (let i = 0; i < rowLength; i++) {
		rowSum += matrixUpperTriangularRow[i] * (solutionColumn[solutionColumn.length - rowLength + i] || 0);
	}

	if (rowSum === bValueOfCurrentRow) {
		// console.log(`true equality`);
		return true;
	}

	if (Math.abs(rowSum - bValueOfCurrentRow) < Math.abs(bValueOfCurrentRow * 0.001)) {
		// console.log(`partial equality`);
		return true;
	}

	if ((bValueOfCurrentRow === 0 && Math.abs(rowSum) < 0.0000001) || (rowSum === 0 && Math.abs(bValueOfCurrentRow) < 0.0000001)) {
		return true;
	}

	return false;
}

const verifyMatrixSolution = (matrix, upperTriangularMatrix, bColumn, upperTriangularBColumn, solutionColumn, isSingularMatrix) => {
	let solutionFailed = false;

	for (let i = 0; i < matrix.length; i++) {
		const matrixRow = matrix[i];
		
		let rowSum = 0;
		for (let j = 0; j < matrixRow.length; j++) {
			rowSum += matrixRow[j] * solutionColumn[j];
		}

		// console.log(`row ${i}: rowSum - ${rowSum}, bColumn - ${bColumn[i]}`);

		if (rowSum === bColumn[i]) {
			// console.log(`row ${i} - true equality`);
			continue;
		}

		if (Math.abs(rowSum - bColumn[i]) < Math.abs(bColumn[i] * 0.001)) {
			// console.log(`row ${i} - partial equality`);
			continue;
		}

		if ((bColumn[i] === 0 && Math.abs(rowSum) < 0.0000001) || (rowSum === 0 && Math.abs(bColumn[i]) < 0.0000001)) {
			continue;
		}

		console.log(`solution failed on row ${i}:`);
		console.log(rowSum);
		console.log(bColumn[i]);
		console.log(`diff: ${(rowSum - bColumn[i])}`);

		solutionFailed = true;
		break;
	}

	if (solutionFailed) {
		console.log('Solution failed');

		if (!isSingularMatrix) {
			console.log('matrix');
			console.log(matrix);
			console.log('upperTriangularMatrix');
			console.log(upperTriangularMatrix);
			console.log('bColumn');
			console.log(bColumn);
			console.log('upperTriangularBColumn');
			console.log(upperTriangularBColumn);
			console.log('solutionColumn');
			console.log(solutionColumn);			
			console.log('Failed but probably shouldn\'t have (OK in cases of nearly singular matrices that are numerically unstable)!');
		}
	} else {
		console.log('Solution passed!');

		if (isSingularMatrix) {
			console.log('matrix');
			console.log(matrix);
			console.log('upperTriangularMatrix');
			console.log(upperTriangularMatrix);
			console.log('bColumn');
			console.log(bColumn);
			console.log('upperTriangularBColumn');
			console.log(upperTriangularBColumn);
			console.log('solutionColumn');
			console.log(solutionColumn);
			console.log(`Passed but it's a singular matrix (OK in some cases)`);
		} else {
			console.log(solutionColumn);
		}
	}
}

const copyMatrix = (matrix, bColumn) => {
	const newMatrix = [];
	for (let i = 0; i < matrix.length; i++) {
		newMatrix.push(matrix[i].slice());
	}
	const newBColumn = bColumn.slice();

	return [newMatrix, newBColumn];
}

// rudimentary check if the row results in a singular matrix without a solution
const checkRowValidity = (rowIndex, matrix, bColumn) => {
	const currentRow = matrix[rowIndex];
	const currentBVal = bColumn[rowIndex];

	let foundNonZero = false;
	for (let i = 0; i < currentRow.length; i++) {
		if (currentRow[i] !== 0) {
			foundNonZero = true;
			break;
		}
	}
	if (!foundNonZero) {
		 if (currentBVal !== 0) {
			return false;
		}
		return true;
	}

	for (let i = 0; i < matrix.length; i++) {
		if (i === rowIndex) {
			continue;
		}

		const comparisonRow = matrix[i];
		const comparisonBVal = bColumn[i];

		let twoRowsDifferByHavingZeroAndNonZeroValuesAtSameIndex = false;
		
		for (var j = 0; j < currentRow.length; j++) {
			if (currentRow[j] === 0 && comparisonRow[j] !== 0) {
				twoRowsDifferByHavingZeroAndNonZeroValuesAtSameIndex = true;
				break;
			}
			if (currentRow[j] !== 0 && comparisonRow[j] === 0) {
				twoRowsDifferByHavingZeroAndNonZeroValuesAtSameIndex = true;				
				break;
			}
		}

		if (twoRowsDifferByHavingZeroAndNonZeroValuesAtSameIndex) {
			continue;
		}

		let foundDifferingCoefficient = false;
		let multiplicationCoefficient = null;
		for (var j = 0; j < currentRow.length; j++) {
			if (currentRow[j] !== 0 && comparisonRow[j] !== 0) {
				if (multiplicationCoefficient === null) {
					multiplicationCoefficient = comparisonRow[j] / currentRow[j]
				} else {
					if ((comparisonRow[j] / currentRow[j]).toFixed(3) !== multiplicationCoefficient.toFixed(3)) {
						foundDifferingCoefficient = true;
						break;
					}
				}
			}
		}

		if (!foundDifferingCoefficient && ((currentBVal * multiplicationCoefficient).toFixed(3) !== comparisonBVal.toFixed(3))) {
			return false;
		}			
	}

	return true;
}

const solveMatrix = (matrix, bColumn) => {
	for (let i = 0; i < matrix.length; i++) {
		if (!checkRowValidity(i, matrix, bColumn)) {
			console.log(`verification failed: checkRowValidity determined that row ${i} isn't valid.`);
		}
	}
	
	const [newMatrix, newBColumn] = copyMatrix(matrix, bColumn);
	const [upperTriangularMatrix, upperTriangularBColumn] = getUpperTriangularMatrix(newMatrix, newBColumn);
	const isSingularMatrix = checkIfSingularMatrix(upperTriangularMatrix, upperTriangularBColumn);
	if (isSingularMatrix) {
		console.log('matrix is singular');
	}
	const solutionColumn = getSolutionColumnForUpperTriangualarMatrix(upperTriangularMatrix, upperTriangularBColumn.slice(), isSingularMatrix);
	verifyMatrixSolution(matrix, upperTriangularMatrix, bColumn, upperTriangularBColumn, solutionColumn, isSingularMatrix);

	return solutionColumn;
}

const testMatrixSolver = () => {
	for (let trial = 0; trial < 100; trial++) {
		const randomMatrixElements = [];
		for (let i = 0; i < 20; i++) {
			randomMatrixElements.push(Math.floor(Math.random() * 10));
		}

		const m = randomMatrixElements;

		let matrix = [
			[m[0], m[1], m[2], m[3]], 
			[m[4], m[5], m[6], m[7]], 
			[m[8], m[9], m[10], m[11]],
			[m[12], m[13], m[14], m[15]],
		];

		let bColumn = [m[16], m[17], m[18], m[19]];

		console.log(`Trial: ${trial}`);
		
		// console.log(matrix);
		// console.log(bColumn);

		solveMatrix(matrix, bColumn);

		console.log(`End of trial: ${trial}`);
	}
}
