const { rspack } = require('@rspack/core');
const config = require('./rspack.config.js');

rspack(config, (error, stats) => {
  if (error || stats.hasErrors()) {
    console.error(error ?? stats.toString({ colors: false }));
    process.exit(1);
  }
});
