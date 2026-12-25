const IN_NODE_MODULES = /[\\/]node_modules[\\/]/;

/**
 * The real path of a source file read through a link of node_modules to a folder outside it (`workspace:*`, `link:`), with `/`,
 * or `undefined`. Such a file is source of the workspace: a bundler inlines it by its real path, so the path of the link must not
 * give its declarations a second identity. A declaration file is not one: it is the boundary of a built package. The files of a
 * package installed from an archive are not either: their real path is in a node_modules too (the store of pnpm).
 */
export function linkedSourcePath(file: string, realpath: (file: string) => string): string | undefined {
  if (!IN_NODE_MODULES.test(file) || /\.d\.[cm]?ts$/.test(file)) return undefined;
  const real = realpath(file).replace(/\\/g, '/');
  return IN_NODE_MODULES.test(real) ? undefined : real;
}
