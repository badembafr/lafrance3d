import { type ParseArgsConfig, parseArgs as parse } from "node:util";

/** Joins `--at -826,280` into `--at=-826,280`: Node takes a value that starts with a minus for another option, and half of the coordinates do. */
export const joined = (given: string[]) =>
  given.reduce<string[]>((kept, word) => {
    const last = kept.at(-1);
    if (last && /^--[^=]+$/.test(last) && /^-\d/.test(word)) kept[kept.length - 1] = `${last}=${word}`;
    else kept.push(word);
    return kept;
  }, []);
/** `parseArgs` of Node, for commands that receive coordinates. */
export const parseArgs = <T extends ParseArgsConfig>(config: T) => parse<T>({ ...config, args: joined(process.argv.slice(2)) });
