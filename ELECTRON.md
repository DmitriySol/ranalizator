> Историческая конфигурация только для x64. Универсальная сборка описана в [BUILD-WINDOWS.md](BUILD-WINDOWS.md).

# Electron Desktop Build

This project can be packaged as a standard Windows desktop app with an installer.

## What was added

- `electron/main.cjs` - Electron main process
- `electron/preload.cjs` - minimal preload bridge
- `electron-builder.json` - installer configuration
- `build/icon.svg` - app icon used by electron-builder

## Development run

1. Start the Vite dev server:

   ```bash
   npm run dev
   ```

2. In a second terminal, launch Electron:

   ```bash
   npx electron electron/main.cjs
   ```

## Build the React app first

```bash
npm run build
```

## Build the Windows installer

```bash
npx electron-builder --win nsis --config electron-builder.json
```

## Notes

- If electron-builder shows engine or build warnings, use Node.js 22 LTS or newer.
- The installer output goes into `release/`.

## Result

- The installer will be created in the `release/` folder.
- The app will install like a normal Windows program.
- The output file is typically named like `Ранализатор-Setup-<version>.exe`.