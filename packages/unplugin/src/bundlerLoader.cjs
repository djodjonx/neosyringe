// The transform is synchronous. This loader only forwards its code and its source map.
module.exports = function neoSyringeLoader(source, map) {
  const { run } = this.query;
  let out;
  try {
    out = run(this, source, map);
  } catch (e) {
    this.callback(e instanceof Error ? e : new Error(String(e)));
    return;
  }
  this.callback(null, out.code, out.map);
};
