/** Every website the app knows. */
import { ArdSource } from './ard/index.ts';
import { ArteSource } from './arte/index.ts';
import type { Source } from './source.ts';
import { ZdfSource } from './zdf/index.ts';

export const createSources = (): Source[] => [new ZdfSource(), new ArdSource(), new ArteSource()];
