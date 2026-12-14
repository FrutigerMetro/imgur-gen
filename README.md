# imgur-gen

A random Imgur image and Streamable video finder. It's a rewrite of [media-random-generator](https://github.com/adamcodd/media-random-generator) by AdamCodd.

Everything is in one file, `index.html`. Double-click it to open it in Chrome or Edge, then press **Load** (or Enter). It needs no server, no build step and no install.

## Changes from the original

- **Streamable works now.** The original guessed 6-character codes, which almost never exist. This version guesses 4-character codes (about a 15% hit rate) and plays the videos in a normal player.
- **Faster Imgur.** It checks many codes at once (parallel checks are adjustable) and skips the Imgur "removed" placeholder.
- **No repeats.** Every code it checks is saved, so you don't see the same image twice. The original never actually saved this history.
- **Viewer.** Use ← → to move, F to favorite, D to download, C to copy the link, O to open it on the site and Esc to close.
- **Favorites tab**, with export to a text file.
- **Filters**: stills or GIFs only, and a minimum size to skip tiny images. Infinite scroll and rate-limit backoff are built in.
- **NSFW filter** (optional). The options are SFW only, NSFW only, or show everything but blur NSFW. It uses the [AdamCodd/vit-base-nsfw-detector](https://huggingface.co/AdamCodd/vit-base-nsfw-detector) model, which downloads once (about 90 MB) the first time you turn the filter on. The "confidence" slider replaces the old 0.75 box: it's how sure the model must be before an image counts as SFW or NSFW.

## If nothing loads when opened as a file

Some browsers block a page opened as a file from downloading other sites' images. If that happens, the page switches to a basic mode where the NSFW filter is off. To get the full version back, run a tiny local server from this folder:

```
python -m http.server 8000 --bind 127.0.0.1
```

Then open http://127.0.0.1:8000. Press Ctrl+C in that terminal to stop the server.
