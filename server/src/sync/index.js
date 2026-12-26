// Full sync of this Daydeck's own database (engine.js explains how).
import { db } from '../db.js';
import { createSync } from './engine.js';
import { setOwnId } from './setup.js';

export const sync = createSync(db);
setOwnId(sync.ownId);
