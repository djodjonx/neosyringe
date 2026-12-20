// The counting wrapper of the analysis bench: it counts every method call on `view.syntax` and `view.semantics`.
// It lives in tests/bench/lib and nothing under packages/*/src imports it (tests/ci/analysis-cost-bench.test.ts guards that).
// A timed run never uses it: the wrapper costs a call each, so the count comes from a run of its own.

/**
 * `view` seen through a counter. Every other member of the view (`revision`, `sourceFiles`, `close`, the recorded program) is the view's own,
 * so an analyzer takes the wrapped view as it takes the real one.
 * @param {object} view a ProgramView
 * @returns {{ view: object, calls: () => number }}
 */
export function countingView(view) {
  let calls = 0;
  const counted = (port) =>
    new Proxy(port, {
      get(target, key) {
        const member = Reflect.get(target, key);
        if (typeof member !== 'function') return member;
        return (...args) => {
          calls += 1;
          return Reflect.apply(member, target, args);
        };
      },
    });
  const syntax = counted(view.syntax);
  const semantics = counted(view.semantics);
  const wrapped = new Proxy(view, {
    get(target, key) {
      if (key === 'syntax') return syntax;
      if (key === 'semantics') return semantics;
      const member = Reflect.get(target, key);
      return typeof member === 'function' ? member.bind(target) : member;
    },
  });
  return { view: wrapped, calls: () => calls };
}
