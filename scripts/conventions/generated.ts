const GENERATED_FILE = /\.generated\.ts$/;

export function isGeneratedPath(path: string): boolean {
  return GENERATED_FILE.test(path);
}
