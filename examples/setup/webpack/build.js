const webpack = require('webpack');
const config = require('./webpack.config.js');

webpack(config, (error, stats) => {
  if (error || stats.hasErrors()) {
    console.error(error ?? stats.toString({ colors: false }));
    process.exit(1);
  }
});
