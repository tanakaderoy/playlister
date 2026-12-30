# Playlister

Copy and sync playlists between **Spotify**, **YouTube Music** and **Apple Music**.
If the target playlist already exists, Playlister adds what's missing to it instead of creating a copy.

- Web app hosted on Netlify
- Android APKs attached to each [GitHub Release](../../releases)

> Status: the first release (v0.1.0) covers Spotify and Apple Music. YouTube Music is coming next. See the [roadmap](docs/roadmap.md).

## Use it

- **Web:** open <https://playlister-app.netlify.app>.
- **Android:** download the latest `.apk` from [GitHub Releases](../../releases/latest), open it, and allow installing from your browser when Android asks. It needs a 64-bit (arm64) phone, which most phones are.

Spotify sign-in only works for accounts that the app's owner has added to its allowlist. Read the [user guide](docs/user-guide.md) for the steps.

## What works

| Service | Copy from | Copy to | How you connect |
|---|---|---|---|
| Spotify | Yes | Yes | Sign in to Spotify |
| Apple Music | Yes, public playlist links | No (read-only) | Nothing to sign in to |
| YouTube Music | Coming next | Coming next | Coming next |

## Privacy

- No Playlister account and no server database.
- Your Spotify sign-in, history, linked playlists and saved progress stay on your device. On Android the sign-in is kept in encrypted storage. In a browser it is kept in local storage, which is not encrypted.
- Your device talks to Spotify directly. Apple Music playlists are read through Playlister's own server functions, which receive the playlist's address and no sign-in.
- When YouTube Music arrives, its sign-in cookie will only be relayed by those functions to YouTube, not stored.

## Limits

- Spotify allows this app a "Personal tier": at most 5 allowlisted users, and Spotify Premium is required.
- Coming with YouTube Music: signing in with Google instead of a cookie copies about 190 songs per day and needs a new sign-in every week while the Google app is in Testing mode. A YouTube playlist holds at most 5,000 tracks.

## Development

Requirements: Node 24 (see `.nvmrc`) and Corepack (`npm i -g corepack && corepack enable`).

```sh
yarn install
cp .env.example .env            # read by the functions
cp .env.example apps/app/.env   # read by the app
```

Fill in your own values, then run these in two terminals:

```sh
yarn dev:functions   # http://127.0.0.1:8888
yarn dev:web         # open http://127.0.0.1:8081, not localhost (Spotify sign-in needs it)
```

Before you push:

- `yarn check`: lint, format check, typecheck and tests
- `yarn format`: apply lint fixes and formatting

More: [agent and contributor guide](CLAUDE.md) · [architecture](docs/architecture.md) · [roadmap](docs/roadmap.md) · [end-to-end test checklist](docs/testing/e2e-checklist.md)

## Releasing

With `main` green:

```sh
git checkout main && git pull
git tag v0.1.0 -m "v0.1.0" && git push origin v0.1.0
```

The tag builds the APK into a GitHub Release and deploys the web app to production. If a release fails, fix it on `main` and tag the next patch version; don't move tags. Details: [docs/ci.md](docs/ci.md#8-how-to-cut-a-release).

## Testing

Before a release, run the [manual end-to-end test checklist](docs/testing/e2e-checklist.md).

## License

MIT
