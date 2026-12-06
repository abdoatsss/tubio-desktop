<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="src/renderer/src/assets/brand/tubio-wordmark-white.svg">
    <img alt="Tubio" src="src/renderer/src/assets/brand/tubio-wordmark-black.svg" width="260">
  </picture>
</p>

<p align="center"><b>A calm, cinematic YouTube client for macOS, Windows and Android TV.</b></p>

<p align="center">
  🤍 <b>Enjoying Tubio Desktop? <a href="https://buymeacoffee.com/abdoatsss">Support my work on Buy Me a Coffee</a></b> 🤍<br>
  <sub>Tubio is free, open source, has no ads and no tracking. Every coffee helps keep it going.</sub>
</p>

<p align="center">
  <img src="screenshots/home.jpg" alt="Tubio Desktop home screen" width="100%">
</p>

<table>
  <tr>
    <td width="64%"><img src="screenshots/music.jpg" alt="Tubio Desktop music player"></td>
    <td width="36%"><img src="screenshots/download.jpg" alt="Tubio Desktop quality download sheet"></td>
  </tr>
</table>

## Features

- **Calm, cinema-first UI.** Full-bleed hero artwork, clean shelves, glass surfaces and a quiet sidebar without algorithmic clutter.
- **Built-in Music mode.** Dedicated Song / Video switcher, lyrics, Up Next queue, and clean artwork player.
- **Offline downloads.** Quality picker and chunked downloader with `ffmpeg` muxing (MP4, WebM, M4A, Opus) and optional subtitles.
- **Who's watching?** Multiple Google profiles plus Guest mode, using Google's device sign-in flow and OS keychain storage (`safeStorage`).
- **Smooth streaming & SponsorBlock.** SABR streaming via `googlevideo` + Shaka Player, PoToken generation via `bgutils-js`, and automatic SponsorBlock segment skipping.
- **Private by design.** No telemetry, no analytics, no ads, and no backend servers.

## Install

Download directly or browse all files on [Releases](https://github.com/abdoatsss/tubio-desktop/releases/latest):

| Platform | Direct Download | Notes |
|---|---|---|
| macOS (Apple Silicon) | [Tubio-mac-arm64.dmg](https://github.com/abdoatsss/tubio-desktop/releases/latest/download/Tubio-mac-arm64.dmg) | Ad-hoc signed when built without an Apple Developer ID (if Gatekeeper warns, right-click **Open** or allow in **System Settings › Privacy & Security**) |
| Windows (x64 / ARM64) | [Tubio-win-x64-setup.exe](https://github.com/abdoatsss/tubio-desktop/releases/latest/download/Tubio-win-x64-setup.exe) | NSIS installer with bundled `ffmpeg.exe` |

## Android TV

The same interface, built for the couch. The Android TV app runs the desktop frontend in a full-screen WebView with a small Kotlin host around it: a local proxy for YouTube traffic, SQLite storage and Android Keystore token encryption. Everything is driven by the remote: arrow-key focus across shelves and the sidebar, OK to play, hold OK for item actions (add to queue, save to playlist, start radio), Back steps out, and media keys work in the player. It includes the full Tubio Music mode; downloads are left out on TV.

<table>
  <tr>
    <td width="50%"><img src="screenshots/tv-player.jpg" alt="Tubio on Android TV: video player"></td>
    <td width="50%"><img src="screenshots/tv-music-player.jpg" alt="Tubio on Android TV: music player"></td>
  </tr>
  <tr>
    <td width="50%"><img src="screenshots/tv-search.jpg" alt="Tubio on Android TV: search"></td>
    <td width="50%"><img src="screenshots/tv-music.jpg" alt="Tubio on Android TV: Tubio Music"></td>
  </tr>
</table>

Build and install (needs JDK 21 and the Android SDK; set `sdk.dir` in `tv/android/local.properties`):

```bash
npm run tv:apk     # builds the web bundle and a debug APK
adb install -r tv/android/app/build/outputs/apk/debug/app-debug.apk
```

`npm run tv:dev` runs the TV build in a desktop browser at `http://127.0.0.1:47700` with a Node stand-in for the Android host (Backspace acts as the remote's Back button). Release builds are signed when `tv/android/keystore.properties` (or the `TUBIO_KEYSTORE_*` environment variables) is present.

## Build from Source

Requires Node.js 22+:

```bash
git clone https://github.com/abdoatsss/tubio-desktop.git
cd tubio-desktop
npm install
npm run dev
```

To run checks and build installers locally:

```bash
npm run typecheck
npm run lint
npm test
npm run dist:mac   # macOS .dmg
npm run dist:win   # Windows .exe
```

## Automated Releases & Signing

GitHub Actions automates builds and releases in [`.github/workflows/build.yml`](.github/workflows/build.yml) and [`.github/workflows/release.yml`](.github/workflows/release.yml):

- **On every push / PR:** runs `typecheck`, `lint`, `test`, `build`, and packages macOS `.dmg` + Windows `.exe` artifacts.
- **On `v*` tag push (or manual Release workflow):** builds installers, generates `SHA256SUMS.txt`, and publishes a GitHub Release automatically.
- **Signing:**
  - **macOS:** automatically ad-hoc signs `Tubio.app` via [`build/afterPack.cjs`](build/afterPack.cjs) when no certificate is present, or uses `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD`, and notarization secrets (`APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` or App Store Connect API key secrets) when configured.
  - **Windows:** automatically signs with `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD` when configured (or builds cleanly without them).

## Credits

- [Tubio](https://github.com/abdoatsss/tubio) — sibling Android TV client.
- [youtubei.js](https://github.com/LuanRT/YouTube.js), [googlevideo](https://github.com/LuanRT/googlevideo), [bgutils-js](https://github.com/LuanRT/BgUtils), [Shaka Player](https://github.com/shaka-project/shaka-player), and [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static).
- convx — for the inspiration.

## License

[GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE).

Tubio Desktop is not affiliated with, endorsed by, or sponsored by Google or YouTube. Provided "as is", without warranty.
