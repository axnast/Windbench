/**
 * Minimal row-major n×n matrix helpers for the ES-EKF.
 *
 * No dependency, no recursion, no hidden mutable scratch state. Matrices are
 * Float64Arrays of length n·n; vectors passed to `matVecN` are plain arrays.
 */

export function identityN(n: number): Float64Array {
  const out = new Float64Array(n * n);
  for (let index = 0; index < n; index++) out[index * n + index] = 1;
  return out;
}

export function matMulN(
  a: Float64Array,
  b: Float64Array,
  n: number,
): Float64Array {
  const out = new Float64Array(n * n);
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      let sum = 0;
      for (let k = 0; k < n; k++) sum += a[row * n + k]! * b[k * n + col]!;
      out[row * n + col] = sum;
    }
  }
  return out;
}

export function transposeN(a: Float64Array, n: number): Float64Array {
  const out = new Float64Array(n * n);
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) out[col * n + row] = a[row * n + col]!;
  }
  return out;
}

export function matAddN(a: Float64Array, b: Float64Array): Float64Array {
  const out = new Float64Array(a.length);
  for (let index = 0; index < a.length; index++) out[index] = a[index]! + b[index]!;
  return out;
}

export function matScaleN(a: Float64Array, scale: number): Float64Array {
  const out = new Float64Array(a.length);
  for (let index = 0; index < a.length; index++) out[index] = a[index]! * scale;
  return out;
}

export function matVecN(
  a: Float64Array,
  v: readonly number[],
  rows: number,
  cols: number,
): Float64Array {
  const out = new Float64Array(rows);
  for (let row = 0; row < rows; row++) {
    let sum = 0;
    for (let col = 0; col < cols; col++) sum += a[row * cols + col]! * (v[col] ?? 0);
    out[row] = sum;
  }
  return out;
}

export function symmetrizeN(a: Float64Array, n: number): Float64Array {
  const out = new Float64Array(a.length);
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      out[row * n + col] = 0.5 * (a[row * n + col]! + a[col * n + row]!);
    }
  }
  return out;
}

/**
 * Solve A·X = B by Gauss–Jordan with partial pivoting.
 * `a` is n×n and `b` is n×m; the result is n×m.
 */
export function solveN(a: Float64Array, b: Float64Array, n: number, m: number): Float64Array {
  const augment = new Float64Array(n * (n + m));
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) augment[row * (n + m) + col] = a[row * n + col]!;
    for (let col = 0; col < m; col++) {
      augment[row * (n + m) + n + col] = b[row * m + col]!;
    }
  }
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let best = Math.abs(augment[col * (n + m) + col]!);
    for (let row = col + 1; row < n; row++) {
      const value = Math.abs(augment[row * (n + m) + col]!);
      if (value > best) {
        best = value;
        pivotRow = row;
      }
    }
    if (best <= Number.EPSILON) throw new RangeError("matrix is singular");
    if (pivotRow !== col) {
      for (let j = 0; j < n + m; j++) {
        const tmp = augment[col * (n + m) + j]!;
        augment[col * (n + m) + j] = augment[pivotRow * (n + m) + j]!;
        augment[pivotRow * (n + m) + j] = tmp;
      }
    }
    const pivot = augment[col * (n + m) + col]!;
    for (let j = 0; j < n + m; j++) {
      augment[col * (n + m) + j] = augment[col * (n + m) + j]! / pivot;
    }
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = augment[row * (n + m) + col]!;
      if (factor === 0) continue;
      for (let j = 0; j < n + m; j++) {
        augment[row * (n + m) + j] =
          augment[row * (n + m) + j]! - factor * augment[col * (n + m) + j]!;
      }
    }
  }
  const out = new Float64Array(n * m);
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < m; col++) {
      out[row * m + col] = augment[row * (n + m) + n + col]!;
    }
  }
  return out;
}
