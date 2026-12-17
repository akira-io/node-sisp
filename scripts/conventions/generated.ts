const GENERATED_FILE = /\.generated\.[cm]?[jt]sx?$/;

export function isGeneratedPath(path: string): boolean {
  return GENERATED_FILE.test(path);
}
