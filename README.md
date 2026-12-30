# Playlister

Copy and sync playlists between **Spotify**, **YouTube Music** and **Apple Music**.
If the target playlist already exists, Playlister updates it and removes duplicates instead of creating a copy.

- Web app hosted on Netlify
- Android APKs attached to each [GitHub Release](../../releases)

> Status: early development. See [docs/roadmap.md](docs/roadmap.md) once available.

## Development

Requirements: Node 22+, Corepack (`npm i -g corepack && corepack enable`).

```sh
yarn install
```

Root scripts:

- `yarn dev:web`: start the web app
- `yarn dev:functions`: serve the Netlify functions locally
- `yarn check`: lint, format check, typecheck and tests
- `yarn format`: apply lint fixes and formatting

## Testing

Before a release, run the [manual end-to-end test checklist](docs/testing/e2e-checklist.md).

## License

MIT
