/**
 * Translates compressed pictures into a format that the graphics card reads, away from the game.
 * three.js writes this program into a file of its own at run time, which the security rules of the site forbid: here it is an ordinary file of the site, with the same code.
 */
// @ts-expect-error: three.js does not describe this file.
import BASIS from "three/examples/jsm/libs/basis/basis_transcoder.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";

// Names that the program of three.js expects to find around it.
const { EngineFormat, EngineType, TranscoderFormat, BasisFormat, BasisWorker } = KTX2Loader as unknown as Record<string, object> & {
  BasisWorker: () => void;
};
Object.assign(self, { BASIS, _EngineFormat: EngineFormat, _EngineType: EngineType, _TranscoderFormat: TranscoderFormat, _BasisFormat: BasisFormat });
BasisWorker();
