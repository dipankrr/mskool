// Learn more https://docs.expo.dev/guides/customizing-metro/
// Sentry's wrapper is Expo's default config plus a serializer that stamps a
// debug id into each bundle and its source map, so crash reports from a store
// build or an OTA update map back to our source (ADR-092).
const { getSentryExpoConfig } = require("@sentry/react-native/metro");

const config = getSentryExpoConfig(__dirname);

// Keep the watcher out of native build output.
//
// Gradle writes tens of thousands of files into android/app/build while Metro
// is running. On Windows Metro falls back to a polling watcher, and that
// watcher crashes hard when it meets a path it cannot lstat — a local build
// produced a directory literally named "?" under build/intermediates, and
// Metro died with `UNKNOWN: unknown error, lstat '...'`. Nothing under these
// directories is JavaScript we serve, so ignoring them is both safer and
// faster to index.
const existing = config.resolver.blockList;
const blockList = [
  ...(Array.isArray(existing) ? existing : existing ? [existing] : []),
  /[\\/]android[\\/]build[\\/].*/,
  /[\\/]android[\\/]app[\\/]build[\\/].*/,
  /[\\/]android[\\/]\.cxx[\\/].*/,
  /[\\/]ios[\\/]build[\\/].*/,
];

// Metro passes this list to metro-file-map as its ignore set, so it excludes
// the directories from watching as well as from resolution.
config.resolver.blockList = blockList;

module.exports = config;
