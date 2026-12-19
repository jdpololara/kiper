/**
 * difflib.SequenceMatcher(None, a, b).ratio() de Python, con el mismo algoritmo (y la misma heurística «autojunk»
 * para secuencias de 200 o más elementos), para que el parecido entre nombres dé exactamente lo mismo que en Flask.
 */
export function ratio(a: string, b: string): number {
  const A = [...a], B = [...b];
  const la = A.length, lb = B.length;
  if (la + lb === 0) return 1;
  // b2j: posiciones de cada elemento en b (sin los «populares» si b es largo)
  const b2j = new Map<string, number[]>();
  B.forEach((ch, i) => {
    if (!b2j.has(ch)) b2j.set(ch, []);
    b2j.get(ch)!.push(i);
  });
  if (lb >= 200) {
    const ntest = Math.floor(lb / 100) + 1;
    for (const [ch, idx] of [...b2j]) if (idx.length > ntest) b2j.delete(ch);
  }
  function masLarga(alo: number, ahi: number, blo: number, bhi: number): [number, number, number] {
    let besti = alo, bestj = blo, bestsize = 0;
    let j2len = new Map<number, number>();
    for (let i = alo; i < ahi; i++) {
      const nuevo = new Map<number, number>();
      for (const j of b2j.get(A[i]) ?? []) {
        if (j < blo) continue;
        if (j >= bhi) break;
        const k = (j2len.get(j - 1) ?? 0) + 1;
        nuevo.set(j, k);
        if (k > bestsize) {
          besti = i - k + 1;
          bestj = j - k + 1;
          bestsize = k;
        }
      }
      j2len = nuevo;
    }
    // isjunk=None: no hay basura, así que se extiende con cualquier elemento igual (los «populares» de autojunk)
    while (besti > alo && bestj > blo && A[besti - 1] === B[bestj - 1]) {
      besti--;
      bestj--;
      bestsize++;
    }
    while (besti + bestsize < ahi && bestj + bestsize < bhi && A[besti + bestsize] === B[bestj + bestsize]) bestsize++;
    return [besti, bestj, bestsize];
  }
  let coincidencias = 0;
  const cola: [number, number, number, number][] = [[0, la, 0, lb]];
  while (cola.length) {
    const [alo, ahi, blo, bhi] = cola.pop()!;
    const [i, j, k] = masLarga(alo, ahi, blo, bhi);
    if (k) {
      coincidencias += k;
      if (alo < i && blo < j) cola.push([alo, i, blo, j]);
      if (i + k < ahi && j + k < bhi) cola.push([i + k, ahi, j + k, bhi]);
    }
  }
  return (2 * coincidencias) / (la + lb);
}
