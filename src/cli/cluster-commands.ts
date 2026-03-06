import { closeDb, getDb } from '../db/index.js';
import { runClustering, buildClusterReport } from '../cluster/index.js';
import { allMigrations, runMigrations } from '../migrations/index.js';

interface ClusterOpts {
  viewportDays: string;
}

export function clusterCommand(opts: ClusterOpts): void {
  const viewportDays = Number.parseInt(opts.viewportDays, 10);

  console.log(`cluster: viewportDays=${viewportDays}\n`);

  const db = getDb();

  try {
    runMigrations(db, allMigrations);

    const stats = runClustering(db, viewportDays);

    console.log('\n=== Clustering Summary ===');
    console.log(`  Edges:       ${stats.edgeCount}`);
    console.log(`  Nodes:       ${stats.nodeCount}`);
    console.log(`  Clusters:    ${stats.clusterCount}`);
    console.log(`  Modularity:  ${stats.modularity.toFixed(4)}`);
    console.log(`  Passes:      ${stats.passes}`);
    if (stats.clusterRunId) {
      console.log(`  Run ID:      ${stats.clusterRunId}`);
    }
  } catch (err) {
    console.error(`Clustering failed: ${(err as Error).message}`);
    process.exitCode = 1;
  } finally {
    closeDb();
  }
}

export function clustersReportCommand(): void {
  const db = getDb();

  try {
    runMigrations(db, allMigrations);

    const summaries = buildClusterReport(db);

    if (summaries.length === 0) {
      console.log('No cluster runs found. Run: npm run cli -- cluster');
      return;
    }

    const top10 = summaries.slice(0, 10);

    console.log(`=== Cluster Report (top ${top10.length} of ${summaries.length}) ===\n`);

    for (const cluster of top10) {
      console.log(`--- Cluster ${cluster.clusterId} (${cluster.size} members) ---`);

      // Category mix
      const catEntries = Object.entries(cluster.categoryMix)
        .sort((a, b) => b[1] - a[1]);
      const catStr = catEntries.map(([c, n]) => `${c}:${n}`).join('  ');
      console.log(`  Categories: ${catStr}`);

      // Top hashtags
      if (cluster.topHashtags.length > 0) {
        const tagStr = cluster.topHashtags.map((t) => `#${t.tag}(${t.count})`).join('  ');
        console.log(`  Top tags:   ${tagStr}`);
      }

      // Hubs
      if (cluster.hubs.length > 0) {
        console.log('  Hubs:');
        for (const hub of cluster.hubs) {
          console.log(`    @${hub.username}  degree=${hub.weightedDegree.toFixed(2)}`);
        }
      }

      console.log('');
    }
  } catch (err) {
    console.error(`Report failed: ${(err as Error).message}`);
    process.exitCode = 1;
  } finally {
    closeDb();
  }
}
