// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Param, Selection } from '@uwdata/mosaic-core';
import { Slider } from '../src/Slider.js';

/** Create a slider that gets its range from the query result, as with *from* and *column*. */
function columnSlider(options, range = { min: 1990, max: 2020 }) {
  return new Slider({ from: 't', column: 'year', step: 1, ...options }).queryResult([range]);
}

function shown(slider) {
  return { thumb: +slider.slider.value, label: slider.curval.innerText };
}

describe('Slider with a range from a column', () => {
  it('keeps an initial value outside the default range of 0 to 100', () => {
    const slider = columnSlider({ as: Selection.single(), value: 2005 });
    expect(shown(slider)).toEqual({ thumb: 2005, label: '2005' });
  });

  it('shows the value of its param', () => {
    const as = Param.value(2005);
    expect(shown(columnSlider({ as }))).toEqual({ thumb: 2005, label: '2005' });
    expect(as.value).toBe(2005);
  });

  it('keeps a fraction with the default step', () => {
    const slider = columnSlider({ value: 0.25, step: undefined }, { min: 0, max: 1 });
    expect(shown(slider)).toEqual({ thumb: 0.25, label: '0.25' });
  });

  it('keeps a value picked before the range is known', () => {
    const as = Param.value(5);
    const slider = new Slider({ from: 't', column: 'year', as });
    slider.slider.value = '7';
    slider.slider.dispatchEvent(new Event('input'));
    slider.queryResult([{ min: 0, max: 10 }]);
    expect(as.value).toBe(7);
    expect(shown(slider)).toEqual({ thumb: 7, label: '7' });
  });
});
