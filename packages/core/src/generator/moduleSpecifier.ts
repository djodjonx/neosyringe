import path from 'node:path';

/** A different Windows drive/share cannot be expressed as a relative import. */
export function moduleSpecifier(fromDirectory: string, file: string): string {
  const windowsPath = /^(?:[a-z]:[\\/]|[\\/]{2}[^\\/])/i;
  const paths = windowsPath.test(fromDirectory) || windowsPath.test(file) ? path.win32 : path;
  if (!paths.isAbsolute(file)) return file;
  if (paths === path.win32
    && paths.parse(paths.resolve(fromDirectory)).root.toLowerCase() !== paths.parse(paths.resolve(file)).root.toLowerCase()) {
    return file.replace(/\\/g, '/');
  }
  const relative = paths.relative(fromDirectory, file).replace(/\\/g, '/');
  return paths.isAbsolute(relative) || relative.startsWith('.') ? relative : `./${relative}`;
}
