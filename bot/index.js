/* What Cloudflare runs: the bot, the photo albums and the compiled picture module. */
import media from "./media.wasm";
import { Album, useMedia } from "./album.js";
export { default } from "./worker.js";
useMedia(media);
export { Album };
