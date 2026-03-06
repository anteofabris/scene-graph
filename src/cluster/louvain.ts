/**
 * Louvain community detection on a weighted undirected graph.
 *
 * Input:  list of edges {a, b, weight}
 * Output: Map<nodeId, communityId>
 *
 * Implementation follows the original Blondel et al. (2008) algorithm:
 *   Phase 1: greedily move nodes to neighbor communities for max modularity gain
 *   Phase 2: contract communities into super-nodes, repeat
 */

export interface WeightedEdge {
  a: string;
  b: string;
  weight: number;
}

export interface LouvainResult {
  communities: Map<string, string>;
  modularity: number;
  passes: number;
}

interface Neighbor {
  node: number;
  weight: number;
}

export function louvain(edges: WeightedEdge[], resolution = 1.0): LouvainResult {
  if (edges.length === 0) {
    return { communities: new Map(), modularity: 0, passes: 0 };
  }

  const nodeSet = new Set<string>();
  for (const e of edges) {
    nodeSet.add(e.a);
    nodeSet.add(e.b);
  }
  const originalNodes = [...nodeSet];
  const n0 = originalNodes.length;

  const idToIdx = new Map<string, number>();
  for (let i = 0; i < n0; i++) idToIdx.set(originalNodes[i], i);

  // Build adjacency
  let adj: Neighbor[][] = Array.from({ length: n0 }, () => []);
  let m2 = 0;
  for (const e of edges) {
    const ai = idToIdx.get(e.a)!;
    const bi = idToIdx.get(e.b)!;
    adj[ai].push({ node: bi, weight: e.weight });
    adj[bi].push({ node: ai, weight: e.weight });
    m2 += 2 * e.weight;
  }

  if (m2 === 0) {
    const result = new Map<string, string>();
    for (const node of originalNodes) result.set(node, node);
    return { communities: result, modularity: 0, passes: 0 };
  }

  let n = n0;
  let community: number[] = Array.from({ length: n }, (_, i) => i);
  let k: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (const nb of adj[i]) sum += nb.weight;
    k[i] = sum;
  }

  const mappings: number[][] = [];
  let totalPasses = 0;

  for (let phase = 0; phase < 20; phase++) {
    const moved = phase1(adj, community, k, m2, n, resolution);
    totalPasses++;
    if (!moved) break;

    mappings.push([...community]);

    const contracted = contractGraph(adj, community, k, n);
    if (contracted.n >= n) break;

    adj = contracted.adj;
    community = contracted.community;
    k = contracted.k;
    n = contracted.n;
  }

  // Resolve original node -> final community
  const result = new Map<string, string>();
  for (let i = 0; i < n0; i++) {
    let c = i;
    for (const mapping of mappings) {
      c = mapping[c];
    }
    result.set(originalNodes[i], `c${c}`);
  }

  const mod = computeModularity(edges, result, m2, resolution);

  return { communities: result, modularity: mod, passes: totalPasses };
}

function phase1(
  adj: Neighbor[][],
  community: number[],
  k: number[],
  m2: number,
  n: number,
  resolution: number,
): boolean {
  const sigmaTotal = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    sigmaTotal[community[i]] += k[i];
  }

  let improved = false;

  for (let pass = 0; pass < 100; pass++) {
    let moved = false;

    for (let i = 0; i < n; i++) {
      const ci = community[i];
      const ki = k[i];

      const weightToCommunity = new Map<number, number>();
      weightToCommunity.set(ci, 0);

      for (const nb of adj[i]) {
        const cj = community[nb.node];
        weightToCommunity.set(cj, (weightToCommunity.get(cj) ?? 0) + nb.weight);
      }

      const wIn = weightToCommunity.get(ci) ?? 0;

      // Remove i from its community
      sigmaTotal[ci] -= ki;

      let bestComm = ci;
      let bestGain = 0;

      for (const [cj, wTo] of weightToCommunity) {
        const gain = wTo - resolution * (sigmaTotal[cj] * ki) / m2;
        const lossFromRemoval = wIn - resolution * (sigmaTotal[ci] * ki) / m2;
        const deltaQ = gain - lossFromRemoval;

        if (deltaQ > bestGain) {
          bestGain = deltaQ;
          bestComm = cj;
        }
      }

      community[i] = bestComm;
      sigmaTotal[bestComm] += ki;

      if (bestComm !== ci) {
        moved = true;
        improved = true;
      }
    }

    if (!moved) break;
  }

  return improved;
}

function contractGraph(
  adj: Neighbor[][],
  community: number[],
  k: number[],
  n: number,
): { adj: Neighbor[][]; community: number[]; k: number[]; n: number } {
  // Renumber communities to 0..nc-1
  const commSet = new Set<number>();
  for (let i = 0; i < n; i++) commSet.add(community[i]);
  const comms = [...commSet].sort((a, b) => a - b);
  const commToIdx = new Map<number, number>();
  for (let i = 0; i < comms.length; i++) commToIdx.set(comms[i], i);

  const nc = comms.length;

  // Remap community array in place
  for (let i = 0; i < n; i++) {
    community[i] = commToIdx.get(community[i])!;
  }

  // Build contracted edges
  const edgeMap = new Map<string, number>();
  const newK = new Array<number>(nc).fill(0);

  for (let i = 0; i < n; i++) {
    const ci = community[i];
    newK[ci] += k[i];
    for (const nb of adj[i]) {
      const cj = community[nb.node];
      if (ci === cj) continue;
      const key = ci < cj ? `${ci}|${cj}` : `${cj}|${ci}`;
      edgeMap.set(key, (edgeMap.get(key) ?? 0) + nb.weight);
    }
  }

  const newAdj: Neighbor[][] = Array.from({ length: nc }, () => []);
  for (const [key, w] of edgeMap) {
    const [a, b] = key.split('|').map(Number);
    const halfW = w / 2; // each undirected edge counted from both sides
    newAdj[a].push({ node: b, weight: halfW });
    newAdj[b].push({ node: a, weight: halfW });
  }

  const newCommunity = Array.from({ length: nc }, (_, i) => i);

  return { adj: newAdj, community: newCommunity, k: newK, n: nc };
}

function computeModularity(
  edges: WeightedEdge[],
  communities: Map<string, string>,
  m2: number,
  resolution: number,
): number {
  if (m2 === 0) return 0;

  const kMap = new Map<string, number>();
  for (const e of edges) {
    kMap.set(e.a, (kMap.get(e.a) ?? 0) + e.weight);
    kMap.set(e.b, (kMap.get(e.b) ?? 0) + e.weight);
  }

  let q = 0;
  for (const e of edges) {
    if (communities.get(e.a) === communities.get(e.b)) {
      q += e.weight - resolution * ((kMap.get(e.a) ?? 0) * (kMap.get(e.b) ?? 0)) / m2;
    }
  }

  return q / (m2 / 2);
}
