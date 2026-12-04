/** Shared palette for the map and the panels (one colour per rule, V1). */
import type { EdgeKind, RuleId } from '../types';

export const RULE_COLORS: Record<RuleId, string> = {
  bma50_setback: '#e4572e', // road setback
  bma51_splay: '#f3a712', // corner splay
  plan40_canal: '#2e86ab', // canal strip
  bma54_openings: '#a23b72', // windows
  bma55_clearance: '#6c757d', // clearance
  bma52_7_rear: '#8f6b3a', // rear walkway
  bma49_2to1: '#3b8ea5', // 2:1 plane
  ord5_17_height: '#2b2d42', // height cap
};

export const EDGE_COLORS: Record<EdgeKind, string> = {
  road: '#e4572e',
  canal: '#2e86ab',
  neighbour: '#7a7f87',
};

export const COLORS = {
  envelope: '#3d7eff',
  designFloor: '#f4efe6',
  designSlab: '#3a3a3a',
  plot: '#111827',
  contextMeasured: '#c9c4bb',
  contextEstimated: '#e3dfd8',
  zone: '#7b2cbf',
  pass: '#1a7f37',
  fail: '#cf222e',
  warn: '#bf8700',
  info: '#0969da',
};
