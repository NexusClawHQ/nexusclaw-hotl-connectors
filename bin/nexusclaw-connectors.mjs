#!/usr/bin/env node
/**
 * NexusClaw HOTL Connectors CLI (Zero External Dependencies)
 *
 * Commands:
 *   list                                    List all 8 non-invasive SoR overlay adapters
 *   demo --all [--db <path>] [--json | --format markdown]       Run all 8 adapters (green-lane, HITL, RBAC) + verify ledger
 *   simulate --adapter <id> [--scenario green|exception|rbac] [--db <path>] [--json]
 *   verify-ledger [--db <path>] [--json]    Verify SHA-256 rollback ledger chain integrity
 */

import fs from 'node:fs';
import { ADAPTER_LIST } from '../adapters/index.mjs';
import { DECISION_TYPES, HotlConnectorPipeline } from '../src/hotl-pipeline.mjs';

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--help' || token === '-h') {
      flags.help = true;
    } else if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
    } else {
      positionals.push(token);
    }
  }
  return { command: positionals[0] || 'help', positionals, flags };
}

function printHelp() {
  console.log(`NexusClaw HOTL Connectors CLI (v1.0.0) — Non-Invasive System-of-Action Overlay

Usage:
  nexusclaw-connectors list [--json]
  nexusclaw-connectors demo --all [--db <sqlite-path>] [--json | --format markdown]
  nexusclaw-connectors simulate --adapter <name> [--scenario green|exception|rbac] [--db <sqlite-path>] [--json]
  nexusclaw-connectors verify-ledger [--db <sqlite-path>] [--json]

Available adapters:
  ${ADAPTER_LIST.map((a) => a.ADAPTER_META.id).join(', ')}
`);
}

function createPipeline(dbPath = ':memory:') {
  return new HotlConnectorPipeline({
    dbPath,
    adapters: ADAPTER_LIST
  });
}

function handleList(flags) {
  const rows = ADAPTER_LIST.map((a) => ({
    id: a.ADAPTER_META.id,
    sourceSystem: a.ADAPTER_META.sourceSystem,
    category: a.ADAPTER_META.category,
    mappedObjects: a.ADAPTER_META.mappedObjects,
    digitalRoles: a.ADAPTER_META.digitalRoles,
    mutatesSorSchema: a.ADAPTER_META.mutatesSorSchema
  }));

  if (flags.json) {
    console.log(JSON.stringify({ totalAdapters: rows.length, adapters: rows }, null, 2));
    return 0;
  }

  console.log('NexusClaw Non-Invasive SoA Overlay Adapters (8 Registered, 0 SoR Schema Mutations)\n');
  console.log(
    `${'ADAPTER ID'.padEnd(24)} ${'SOURCE SYSTEM'.padEnd(26)} ${'OBJECTS'.padEnd(24)} ${'ROLES'.padEnd(18)} MUTATES_SOR`
  );
  console.log('-'.repeat(106));
  for (const r of rows) {
    console.log(
      `${r.id.padEnd(24)} ${r.sourceSystem.slice(0, 25).padEnd(26)} ${r.mappedObjects.join(',').padEnd(24)} ${r.digitalRoles.join(',').padEnd(18)} ${String(r.mutatesSorSchema)}`
    );
  }
  return 0;
}

function handleDemo(flags) {
  if (!flags.all || (flags.format && (flags.format !== 'markdown' || flags.json))) {
    console.error('Usage: nexusclaw-connectors demo --all [--db <sqlite-path>] [--json | --format markdown]');
    return 1;
  }

  const dbPath = typeof flags.db === 'string' ? flags.db : ':memory:';
  const pipeline = createPipeline(dbPath);
  const runs = [];

  try {
    for (const adapter of ADAPTER_LIST) {
      const id = adapter.ADAPTER_META.id;
      const samples = adapter.ADAPTER_META.sampleEvents;
      runs.push(pipeline.processEvent(id, samples.greenLane));
      runs.push(pipeline.processEvent(id, samples.hitlException));
      if (samples.rbacCrossRegionProbe) {
        runs.push(pipeline.processEvent(id, samples.rbacCrossRegionProbe));
      }
    }

    const summary = pipeline.getLedgerSummary();

    if (flags.json) {
      console.log(
        JSON.stringify(
          {
            totalEventsProcessed: runs.length,
            summary,
            results: runs.map((r) => ({
              seq: r.seq,
              adapterId: r.adapterId,
              eventId: r.eventId,
              region: r.region,
              objectIds: r.objectIds,
              decision: r.decision,
              rollbackToken: r.rollbackToken,
              mutatesSorSchema: r.mutatesSorSchema
            }))
          },
          null,
          2
        )
      );
      return summary.ok ? 0 : 1;
    }

    if (flags.format === 'markdown') {
      console.log('| Adapter | Green lane | HITL exceptions | RBAC blocked |');
      console.log('| --- | ---: | ---: | ---: |');
      for (const [id, events] of Object.entries(Object.groupBy(runs, (run) => run.adapterId))) {
        const count = (decision) => events.filter((event) => event.decision === decision).length;
        console.log(
          `| ${id} | ${count(DECISION_TYPES.GREEN_LANE)} | ${count(DECISION_TYPES.HITL_EXCEPTION)} | ${count(DECISION_TYPES.RBAC_BLOCKED)} |`
        );
      }
      console.log(`\nLedger verified: ${summary.ok} · Entries: ${summary.count} · Root SHA-256: \`${summary.rootHash}\``);
      return summary.ok ? 0 : 1;
    }

    console.log('NexusClaw HOTL Connectors Demo (--all) — Live node:sqlite Rollback Ledger\n');
    console.log(
      `${'SEQ'.padEnd(5)} ${'ADAPTER'.padEnd(24)} ${'REGION'.padEnd(10)} ${'OBJECTS'.padEnd(22)} ${'DECISION'.padEnd(27)} ROLLBACK_TOKEN`
    );
    console.log('-'.repeat(114));
    for (const r of runs) {
      console.log(
        `${String(r.seq).padEnd(5)} ${r.adapterId.padEnd(24)} ${r.region.padEnd(10)} ${r.objectIds.join(',').padEnd(22)} ${r.decision.padEnd(27)} ${r.rollbackToken}`
      );
    }
    console.log('-'.repeat(114));
    console.log(
      `Ledger Verified: ${summary.ok} | Entries: ${summary.count} | Active Objects: ${summary.activeObjectCount} | Root SHA-256: ${summary.rootHash}`
    );
    return summary.ok ? 0 : 1;
  } finally {
    pipeline.close();
  }
}

function handleSimulate(flags) {
  const adapterId = typeof flags.adapter === 'string' ? flags.adapter : '';
  if (!adapterId) {
    console.error('Missing required flag: --adapter <name>');
    return 1;
  }

  const scenario = typeof flags.scenario === 'string' ? flags.scenario.toLowerCase() : 'green';
  const dbPath = typeof flags.db === 'string' ? flags.db : ':memory:';
  const pipeline = createPipeline(dbPath);

  try {
    const adapter = pipeline.getAdapter(adapterId);
    const samples = adapter.ADAPTER_META.sampleEvents;
    let event;

    if (scenario === 'green' || scenario === 'green-lane') {
      event = samples.greenLane;
    } else if (scenario === 'exception' || scenario === 'hitl') {
      event = samples.hitlException;
    } else if (scenario === 'rbac' || scenario === 'rbac-probe') {
      if (samples.rbacCrossRegionProbe) {
        event = samples.rbacCrossRegionProbe;
      } else {
        // Synthesize cross-region probe against any adapter
        event = {
          ...samples.greenLane,
          eventId: `${samples.greenLane.eventId}_rbac_probe`,
          region: 'FORBIDDEN-REGION-99'
        };
      }
    } else {
      console.error(`Unsupported scenario '${scenario}'. Use: green | exception | rbac`);
      return 1;
    }

    const result = pipeline.processEvent(adapterId, event);
    const ledger = pipeline.verifyLedger();

    if (flags.json) {
      console.log(JSON.stringify({ result, ledger }, null, 2));
      return ledger.ok ? 0 : 1;
    }

    console.log(`[SIMULATE] Adapter: ${result.adapterId} (${result.sourceSystem})`);
    console.log(`  Event ID        : ${result.eventId}`);
    console.log(`  Region          : ${result.region}`);
    console.log(`  Mapped Objects  : ${result.objectIds.join(', ')}`);
    console.log(`  HOTL Decision   : ${result.decision}`);
    console.log(`  Rollback Token  : ${result.rollbackToken}`);
    console.log(`  SoR Mutated     : ${result.mutatesSorSchema}`);
    console.log(`  Ledger Verified : ${ledger.ok} (${ledger.rootHash})`);
    console.log(`  Outbound Action : ${JSON.stringify(result.outboundAction)}`);
    return ledger.ok ? 0 : 1;
  } catch (err) {
    console.error(`Simulation failed: ${err.message}`);
    return 1;
  } finally {
    pipeline.close();
  }
}

function handleVerifyLedger(flags) {
  const dbPath = typeof flags.db === 'string' ? flags.db : null;

  if (dbPath) {
    if (!fs.existsSync(dbPath)) {
      console.error(`Ledger SQLite database not found: ${dbPath}`);
      return 1;
    }
    const pipeline = createPipeline(dbPath);
    try {
      const summary = pipeline.getLedgerSummary();
      if (flags.json) {
        console.log(JSON.stringify(summary, null, 2));
      } else {
        console.log(
          `Ledger Check (${dbPath}): ok=${summary.ok} | entries=${summary.count} | rootHash=${summary.rootHash || 'INVALID'} | reason=${summary.reason}`
        );
      }
      return summary.ok ? 0 : 1;
    } finally {
      pipeline.close();
    }
  }

  // Self-check mode against ephemeral in-memory ledger when no --db is provided
  const pipeline = createPipeline(':memory:');
  try {
    for (const adapter of ADAPTER_LIST) {
      pipeline.processEvent(adapter.ADAPTER_META.id, adapter.ADAPTER_META.sampleEvents.greenLane);
    }
    const summary = pipeline.getLedgerSummary();
    if (flags.json) {
      console.log(JSON.stringify({ mode: 'ephemeral-self-check', ...summary }, null, 2));
    } else {
      console.log(
        `Ledger Self-Check (in-memory): ok=${summary.ok} | entries=${summary.count} | rootHash=${summary.rootHash}`
      );
    }
    return summary.ok ? 0 : 1;
  } finally {
    pipeline.close();
  }
}

function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));
  if (flags.help || command === 'help') {
    printHelp();
    process.exit(0);
  }

  let exitCode = 0;
  switch (command) {
    case 'list':
      exitCode = handleList(flags);
      break;
    case 'demo':
      exitCode = handleDemo(flags);
      break;
    case 'simulate':
      exitCode = handleSimulate(flags);
      break;
    case 'verify-ledger':
      exitCode = handleVerifyLedger(flags);
      break;
    default:
      console.error(`Unknown command '${command}'.`);
      printHelp();
      exitCode = 1;
  }
  process.exit(exitCode);
}

main();
