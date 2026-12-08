/** Limits the browser and the server both have to keep. */

/** Also how many episodes of a series are read from a site */
export const MAX_SERIES_EPISODES = 2000;
export const MAX_QUERY_LENGTH = 200;
export const MAX_BATCH_LABEL_LENGTH = 200;
/** Episodes uploaded in one go */
export const MAX_UPLOAD_FILES = 100;
/** The size of the parts an upload is sent in; BODY_SIZE_LIMIT must allow it */
export const UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024;
