## 0.4.0

- Add `trackError` to the main and renderer processes, to report errors to the `Errors` page of the dashboard
- Fix an uncaught exception in the main process when the response to an event fails after its headers arrive (#5)

## 0.3.1

- use new session id format

## 0.3.0

**IMPORTANT** This release contains breaking changes.

- **BREAKING CHANGE**: The import path to track events from the renderer process changed to `@aptabase/electron/renderer`
- Added support for Electron 3+

## 0.2.3

Changed distributed extensions to `.cjs` and `.mjs`

## 0.2.2

Reduced minimum Electron version to v8.x

## 0.2.1

Fix typescript definitions

## 0.2.0

Preload script is no longer required, the SDK now uses fetch via a custom protocol

## 0.1.4

Refactored submodules to simplify setup

## 0.1.3

Added notice when importing `@aptabase/electron` module

## 0.1.2

Fix for disabled contextIsolation

## 0.1.1

Support for contextIsolation

## 0.1.0

Initial release of Electron SDK
