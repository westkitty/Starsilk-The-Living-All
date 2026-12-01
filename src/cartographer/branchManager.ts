import type { StarSystemDefinition } from '../worldbuilder/types';
import { compareHistoricalStates, type HistoricalComparisonResult } from './historicalAtlas';

export interface MapBranchRecord {
  branchId: string;
  parentSystemId: string;
  parentRevisionTimestamp: string;
  purpose: 'experimental' | 'historical_reconstruction' | 'alternate_visual' | 'hypothetical' | 'production';
  createdAt: string;
}

export interface MergeProposal {
  branchId: string;
  targetSystemId: string;
  rejectedCanonAutoPromotion: boolean;
  reasonIfRejected?: string;
  comparison: HistoricalComparisonResult;
}

/**
 * S04 — The Living Map Fork (R24): creates isolated working branches from
 * protected canon or existing maps, compares diffs, and enforces no automatic
 * promotion to canon.
 */
export function createMapFork(
  source: StarSystemDefinition,
  forkName: string,
  purpose: MapBranchRecord['purpose'] = 'experimental',
): { fork: StarSystemDefinition; branchMeta: MapBranchRecord } {
  const fork: StarSystemDefinition = JSON.parse(JSON.stringify(source));
  const now = new Date().toISOString();
  fork.id = `fork_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  fork.name = forkName.trim() || `${source.name} [Fork]`;
  // Critical canon lock: a fork is NEVER canon
  fork.isCanon = false;
  fork.createdAt = now;
  fork.updatedAt = now;

  const branchMeta: MapBranchRecord = {
    branchId: fork.id,
    parentSystemId: source.id,
    parentRevisionTimestamp: source.updatedAt,
    purpose,
    createdAt: now,
  };

  return { fork, branchMeta };
}

export function proposeBranchMerge(
  target: StarSystemDefinition,
  branch: StarSystemDefinition,
): MergeProposal {
  const comparison = compareHistoricalStates(target, branch, target.name, branch.name);
  if (target.isCanon) {
    return {
      branchId: branch.id,
      targetSystemId: target.id,
      rejectedCanonAutoPromotion: true,
      reasonIfRejected: 'Automatic promotion into canonical baseline is forbidden.',
      comparison,
    };
  }
  return {
    branchId: branch.id,
    targetSystemId: target.id,
    rejectedCanonAutoPromotion: false,
    comparison,
  };
}
