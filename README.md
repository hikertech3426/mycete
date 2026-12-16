# MYcete app

Offline field guide and photo identifier for Oregon fungi, lichens, mosses and slime molds.
A web app that installs to the home screen on iPhone and Android and runs with no signal.

## What's in this folder

| Path | What it is |
|---|---|
| `index.html`, `styles.css`, `app.js` | The app |
| `sw.js` | Service worker: stores the whole app on the phone for offline use |
| `manifest.webmanifest`, `icons/` | Home-screen install info and icons |
| `data/species.json` | The 1,610-species database (built by `build_data.py`) |
| `vendor/ort/` | ONNX Runtime Web, which runs the photo model on the phone (MIT license) |
| `model/` | **Empty until training finishes.** Put `mycete.onnx`, `labels.json` and `model_info.json` here from `MYcete/model` on Google Drive |

Without the model files the app runs in checklist-only mode. Everything else works.

## Adding the trained model

1. From Google Drive's `MYcete/model` folder, download `mycete.onnx`, `labels.json` and `model_info.json`.
2. Put them in `model/`.
3. In `sw.js`, bump `VERSION` (for example `mycete-v1` to `mycete-v2`) so phones pick up the change.

## Any later change

Always bump `VERSION` in `sw.js` when changing any file, or installed phones will keep using the old copy.

## Testing on a computer

Serve the folder (it won't work by double-clicking `index.html`):

    python -m http.server 8000

Then open http://localhost:8000.
