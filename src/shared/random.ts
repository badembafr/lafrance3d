/** Series of numbers between 0 and 1, always the same for a given seed: the scenery does not change from one load to the next. */
export const rand = (seed: number) => {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
};
