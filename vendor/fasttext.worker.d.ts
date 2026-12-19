/** Minimal type surface for the vendored fastText Emscripten glue. */
interface Predictions {
  size(): number;
  get(index: number): readonly [score: number, label: string];
  delete(): void;
}

interface FastText {
  loadModel(path: string): void;
  predict(text: string, k: number, threshold: number): Predictions;
  delete(): void;
}

interface Core {
  FS: {
    writeFile(path: string, data: Uint8Array): void;
    unlink(path: string): void;
  };
  FastText: new () => FastText;
}

interface Options {
  instantiateWasm(
    imports: ConstructorParameters<typeof WebAssembly.Instance>[1],
    receive: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void,
  ): WebAssembly.Instance['exports'];
  print(text: string): void;
  printErr(text: string): void;
}

export default function initialize(options: Options): Promise<Core>;
