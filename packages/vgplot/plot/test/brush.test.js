import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { brushGroups } from '../src/interactors/util/brush.js';

/** @param {Record<string, number[]>} facets */
function transforms(facets) {
  const svg = new JSDOM('<svg></svg>').window.document.querySelector('svg');
  const scale = (/** @type {string} */ name) => facets[name] && {
    domain: facets[name].map((_, i) => i),
    apply: (/** @type {number} */ i) => facets[name][i]
  };
  return brushGroups(Object.assign(svg, { scale }), null, 40, 20, 'interval')
    .nodes()
    .map(g => g.getAttribute('transform'));
}

describe('brushGroups', () => {
  it('positions a brush group in each facet', () => {
    expect(transforms({ fx: [40, 300] }))
      .toEqual(['translate(0, 0)', 'translate(260, 0)']);
    expect(transforms({ fy: [20, 120] }))
      .toEqual(['translate(0, 0)', 'translate(0, 100)']);
    expect(transforms({ fx: [40, 300], fy: [20, 120] })).toEqual([
      'translate(0, 0)', 'translate(0, 100)',
      'translate(260, 0)', 'translate(260, 100)'
    ]);
  });
});
